import { runScript, runScriptExpectError } from './helpers';
import { ClassComponent } from '../src/objects/ClassComponent.js';
import { NumericValue } from '../src/objects/NumericValue.js';

type Script = Awaited<ReturnType<typeof runScript>>;

const allInstances = ({ visitor }: Script): ClassComponent[] =>
    [...visitor.dumpInstances().values()];

/** Full net name of a pin, looked up by refdes */
function netOf(result: Script, refdes: string, pin: number): string {
    const found = result.visitor.getScope().netMap.getNets().find(([component, pinId]) =>
        component.assignedRefDes?.toString() === refdes && pinId.toString() === String(pin));
    expect(found).toBeDefined();
    return found![2].toString();
}

describe('ports', () => {
    test('port() is a net component with the port subtype', async () => {
        const result = await runScript(`from "std" import *
at port("A")
wire right 100
add res(1k)
`);
        const ports = allInstances(result).filter(i => i.isPort);
        expect(ports.length).toBeGreaterThan(0);
        ports.forEach(port => {
            expect(port.typeProp).toBe('net');
            expect(port.subtype).toBe('port');
            expect(port.isNetLabel).toBe(false);
        });
    });

    test('a reused port is copied and its copies share one net', async () => {
        const result = await runScript(`from "std" import *
p = port("A")
at p
wire right 100
add res(1k)
at p
wire right 100
add res(2k)
`);
        expect(allInstances(result).filter(i => i.isPort && i._copyFrom !== null)).toHaveLength(2);
        expect(netOf(result, 'R1', 1)).toEqual(netOf(result, 'R2', 1));
    });

    test('separate ports with the same name are not joined by name', async () => {
        const result = await runScript(`from "std" import *
at port("A")
wire right 100
add res(1k)
at port("A")
wire right 100
add res(2k)
`);
        expect(netOf(result, 'R1', 1)).not.toEqual(netOf(result, 'R2', 1));
    });

    test('ports get no refdes and do not consume a counter', async () => {
        const result = await runScript(`from "std" import *
at port("A")
wire right 100
add conn_single_row(2) pin 1
`);
        allInstances(result).filter(i => i.isPort)
            .forEach(port => expect(port.assignedRefDes).toBeNull());
        expect(netOf(result, 'J1', 1)).toBeDefined();
    });

    test('instances of the same module stay separate', async () => {
        const result = await runScript(`from "std" import *
def blk():
    return create module:
        width: 600
        ports:
            left: "A"
            right: "B"
        contains:
            unplaced = port("NOT_A_PIN")
            at port("A")
            wire right 100
            add res(1k)
            wire right 100
            to port("B", "output")

m1 = blk()
m2 = blk()
R10 = res(10)
R20 = res(20)
at R10 pin 1 #= R10
wire right 100
add m1 pin "A"
at m1 pin "B"
wire right 100
add m2 pin "A"
at m2 pin "B"
wire right 100
add R20 pin 1 #= R20
at m1.contains
at m2.contains
`);
        expect(result.hasError).toBe(false);

        // R10 - m1(1k) - m2(1k) - R20 is a series chain with 3 inner nets
        const inner = allInstances(result).filter(i => i.typeProp === 'res'
            && (i.getParam('value') as NumericValue).toNumber() === 1000);
        expect(inner).toHaveLength(2);
        const pinNet = (c: ClassComponent, pin: number): string =>
            netOf(result, c.assignedRefDes!.toString(), pin);
        const [r1, r2] = inner;
        const chain = [pinNet(r1, 1), pinNet(r1, 2), pinNet(r2, 2)];
        expect(new Set(chain).size).toBe(3);
        expect(pinNet(r2, 1)).toEqual(chain[1]);
        expect(netOf(result, 'R10', 1)).toEqual(chain[0]);
        expect(netOf(result, 'R20', 1)).toEqual(chain[2]);
    });

    test('type: "port" is rejected with a hint', async () => {
        const message = await runScriptExpectError(`p = create component:
    pins: 1
    type: "port"
`);
        expect(message).toContain('type: "port" was replaced by type: "net" with subtype: "port"');
    });
});
