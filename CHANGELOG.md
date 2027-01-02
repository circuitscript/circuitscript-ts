# Changelog

## [v0.14.3](https://github.com/circuitscript/circuitscript-ts/compare/v0.14.2...v0.14.3)

[0823b6d](https://github.com/circuitscript/circuitscript-ts/commit/0823b6df423aa9cbe2de2bd5f9175fd2d42262b4)Add sheet date to the title block and KiCad export
- 
- sheet_A1..sheet_A6 take a date argument as the document-wide default,
- and each sheet can override it with ..date. The date is drawn in the
- title block when set and exported to the KiCad title block between
- title and rev.

[4e9bd6d](https://github.com/circuitscript/circuitscript-ts/commit/4e9bd6dd4988402a2ac7878c76fe02ef88c3265f)Export sheet title and revision to the KiCad title block
- 
- Each sheet's title_block takes ..title and ..revision from the sheet's
- frame params, falling back to the sheet type's defaults. The root sheet
- uses the first sheet's sheet type. No title_block is emitted when
- neither value is set.

[137b459](https://github.com/circuitscript/circuitscript-ts/commit/137b459edee6a4886c1999e984ad7c3a9edf7538)Title the KiCad root sheet "Overview"
- 
- The root sheet's title block now always uses the title "Overview". Its
- revision still comes from the document's sheet type, and is left out
- when there is no sheet type.

## [v0.14.2](https://github.com/circuitscript/circuitscript-ts/compare/v0.14.1...v0.14.2) - 2026-12-30

[05614e5](https://github.com/circuitscript/circuitscript-ts/commit/05614e53b6440d2dd234765af6c9d520e1a341d7)Copy imported names into the importing scope
- 
- Imports now follow Python binding rules more closely:
- - `from ... import` and wildcard imports copy variables, functions and
- libraries into the importing scope; wildcard skips `_`-prefixed names.
- An unknown name in a specific import raises an error.
- - Functions are keyed by bare name. A later def, assignment or import
- replaces any earlier symbol of the same name, without a
- function-redefined warning.
- - `lib.X = v` rebinds the library's variable; property access through a
- library resolves variables, functions and nested libraries.
- - Circular imports raise an error instead of recursing.
- - A function call enters the file the function was defined in.
- - The cache deserializer replays functions and top-level blocks in
- source order and skips imported functions when serializing.

[b791b97](https://github.com/circuitscript/circuitscript-ts/commit/b791b978c7469aa17051c5adf7867a96903978ae)Carry dotted imports through wildcard imports and key libraries by file location
- 
- Libraries now get an id from their file's location relative to the main
- script (`sub/user.cst` is `sub.user`; a file outside the main script's
- folder uses its basename). The id sets `__name__`, the library
- namespace and the import-tracking key, so two files with the same
- basename no longer share a namespace. `ImportedLibrary.libraryName` and
- `LibraryPlaceholder.libraryName` are renamed to `libraryId`.
- 
- `from "lib" import *` now also copies the library's dotted imports
- (`sub`, `sub.user`). `__all__` and the `_` rule apply to the first part.
- Each placeholder holds the context it was created in and looks up the
- next part there; an unknown part is reported as not found instead of
- falling back to a property read. Trailers through a library also
- resolve its dotted imports.
- 
- Errors stop at the first missing trailer: `part.missing.value` reports
- `Name not found: part.missing`, and a missing name followed by a call
- reports `Function not found`. An out-of-range index followed by a
- property read reports the index error.

[8234a77](https://github.com/circuitscript/circuitscript-ts/commit/8234a7780db6fd9c6c3724e75cba558f27526aa2)Bind nested imports to their dotted path and add __name__
- 
- Namespace imports now bind the import path with folders as dotted
- parts, as in Python: `import "sub/lib"` binds `sub.lib`, and
- `sub.lib.func()` reaches it, including inside functions. The leading
- part (`sub`) resolves through a placeholder, so two libraries in the
- same folder share it. A leading `./` and trailing `.cst` are dropped;
- `../lib` binds no usable name. The binding name now comes from each
- import statement instead of the file's basename.
- 
- Every file gets `__name__`: "__main__" in the script being run, and
- its dotted import name in an imported file, so an
- `if __name__ == "__main__":` block runs only when the file is run
- directly. The validator no longer reports `__name__` as undefined.

[ad11758](https://github.com/circuitscript/circuitscript-ts/commit/ad117584f83ba6fdc9dfbda7095b85fb3e7c04ed)Match KiCad text justification and angle to the SVG for rotated and flipped symbols
- 
- Replace the per-case anchor and angle logic with one geometric rule,
- textLayoutOf, which rotates and mirrors the text direction and expresses
- it for KiCad angle 0 or 90. Fields store the canonical layout for every
- symbol, symbol text is centered vertically with its position shifted, and
- net labels pair right justification with 180.

[d90f40e](https://github.com/circuitscript/circuitscript-ts/commit/d90f40ef24d939d479633c4ed1acdb7135379339)Add pin_length property to created components
- 
- pin_length (in mils) sets the pin length of a generated component symbol,
- per unit or at the top level. Values must be greater than 0; values that
- are not a multiple of 50 warn that pins will be off the KiCad grid. Module
- ports ignore it. KiCad export emits a separate lib_symbol when the pin
- length differs from the default.

[2c0ab02](https://github.com/circuitscript/circuitscript-ts/commit/2c0ab022093957f2c6be0b23f5da451fb67f31bb)Limit wildcard imports to names listed in __all__
- 
- A library can define `__all__`, a list of names. `from "lib" import *`
- then copies only those variables, functions and libraries, and the rule
- that skips `_`-prefixed names no longer applies. An empty list imports
- nothing. A listed name the library does not define raises an error on a
- wildcard import only; namespace and specific imports ignore `__all__`.
- `__all__` does not carry over to a library that wildcard-imports it.
- 
- The testImport helpers runOk, expectFails and expectReadFromCache move
- to file scope so the new tests can use them.

[9d26791](https://github.com/circuitscript/circuitscript-ts/commit/9d267914b16b6ead0a3976ee7c754b2a4e064bbb)Cleaned up gitignore for tests

[9a8c709](https://github.com/circuitscript/circuitscript-ts/commit/9a8c70970d61b160a9b23e30e4151c8cc9e89744)Apply component modifiers to create graphic components
- 
- Convert SymbolDrawingCommands to a component before applying modifiers
- such as angle and flip, so they take effect on `create graphic` results.
- Add render test script150.

[52b298d](https://github.com/circuitscript/circuitscript-ts/commit/52b298df37894fc97bd122f9e3594a8ca3cb50c5)Set KiCad pin number font size to 30 mils
- 
- Pin names stay at 50 mils (1.27 mm); pin numbers are now emitted at
- 30 mils (0.762 mm) in kicad_sch output.

[1a2bf36](https://github.com/circuitscript/circuitscript-ts/commit/1a2bf364830deb8b060dfcb9f442ec2893101789)Rename import grammar label libraryName to libraryPath

## [v0.14.1](https://github.com/circuitscript/circuitscript-ts/compare/v0.14.0...v0.14.1) - 2026-12-20

[5146a06](https://github.com/circuitscript/circuitscript-ts/commit/5146a06d5af9979f87244ac9addec2a55308a980)Fix defined(), compound assignment and array item properties
- 
- defined() returned true only for references, numbers and strings, and
- returned false for any error raised while evaluating its argument. It now
- returns true for every value that resolves, including null and false, and
- returns false only when a name, property or function in its own argument
- does not exist. Other errors, and errors raised inside a called function,
- are reported as usual. Missing references throw UndefinedReferenceError,
- which is still reported as a ParseError.
- 
- - Resolve the property of an array item from the item, so that
- `items[0].value` can be read and assigned
- - Support array items, nested properties, strings and arrays in compound
- assignment; `+=` now shares its implementation with `+`
- - Raise an error for compound assignment on null or undefined values
- - Adding a tolerance returns a new number and leaves the original
- unchanged
- - Raise "Name not found" or "Function not found" when reading from or
- calling a missing value, including missing library members

[cab5717](https://github.com/circuitscript/circuitscript-ts/commit/cab5717e6b7b03d9aa84e2fc5fd1d35fc18f57f9)Restrict copy to net components and make ports a net subtype
- 
- `copy: true` links the default pin of each copy to the original's net, so
- using it on a physical component silently joined nets. It is now only
- applied to components with type "net". On other types it is ignored and a
- `copy-ignored` warning points at the property.
- 
- - port() is now type "net" with subtype "port", so it can still be copied.
- `type: "port"` is rejected with an error that gives the replacement
- - a port's name does not name a net, otherwise the same port would be
- joined across instances of a module
- - ports no longer get a refdes or appear in the BOM, so connectors in
- designs with ports may be renumbered
- - replace ComponentTypes.port with NetSubtypes.port
- - `copy: 0` is treated as false
- - add testPorts.ts and copy-ignored warning tests, and update the ERC,
- annotation and SVG fixtures

[a48cb21](https://github.com/circuitscript/circuitscript-ts/commit/a48cb2163a80d5d987e884f1b501acd171c781e2)Stop execution on syntax errors and shorten their messages
- 
- A script with lexer or parser errors is no longer executed, so it cannot
- run on ANTLR's repaired version of the code or report follow-on errors.
- The same applies to imported files.
- 
- Errors that ANTLR repairs itself (an extra or missing token) are now
- returned in the render errors instead of only being logged.
- 
- The "expecting {...}" list of possible tokens is dropped from messages.
- Hints with a single expected token are kept.

[bf81f3d](https://github.com/circuitscript/circuitscript-ts/commit/bf81f3d8112b2c59180095164870e48988f02ced)Fix misleading runtime errors
- 
- - Errors inside a function report the line that failed instead of the line
- of the outer call. Errors from an imported file still point at the call,
- since their own position does not exist in the calling file
- - `at point` and `to point` outside a `point:` block raise "Missing point
- name" instead of a raw TypeError
- - Reading an array or string index that is out of range raises "No item at
- index 5: a[5] (length 2)" instead of giving undefined. This also applies to
- conditions such as `if a[5]:`, which counted as false before
- 
- defined(a[5]) is still false, and assigning to a new index still works.

[f905ef6](https://github.com/circuitscript/circuitscript-ts/commit/f905ef6f8aef703ef32d845939174daa803c2aae)Validate an arrange side with a single pin name
- 
- A side with one string entry, such as `left: "VDD"`, was not checked, so an
- unknown name only gave a warning at runtime. It now raises "Could not find
- pin", as sides with several entries and single numbers already do.
- 
- A single alt name, a quoted number, or a name in an `arrange:` written before
- `pins:` now raises this error too, as it does in a list.

[cd0df2c](https://github.com/circuitscript/circuitscript-ts/commit/cd0df2c812dbafdb5e9add37b20889e20bca7a9a)Raise a ParseError for a non-numeric index
- 
- Reading or assigning an index that is not a number, such as a["x"], threw
- a raw TypeError with no position. It now raises "Index must be a number"
- at the position of the index. This also applies inside defined() and when
- a property, call or second index follows, as in a["x"].value.
- 
- Indexes from enumerate() are plain numbers and failed with the same
- TypeError. They can now be used to read and assign array items.

[828fcc7](https://github.com/circuitscript/circuitscript-ts/commit/828fcc71656809665302ec3919566c18cffcdcdc)Warn when a namespace refdes comment is invalid
- 
- The #= comment on an @ call must start with an underscore. Any other name,
- such as `@ load() #= U5`, was ignored without a message and the call got an
- automatic prefix that -u and -j do not save.
- 
- A component-namespace-annotation-invalid warning now names the comment and
- the prefix used instead, at the position of the comment. An empty comment is
- reported too. Prefix assignment is unchanged.

## [v0.14.0](https://github.com/circuitscript/circuitscript-ts/compare/v0.13.1...v0.14.0) - 2026-12-20

[4128a8b](https://github.com/circuitscript/circuitscript-ts/commit/4128a8b69d062363ae4f7ef96c937b05151aa05b)Collect pipeline warnings in a WarnLogger and return them from renderScript
- 
- Warnings were scattered across console.log calls, visitor.warnings and
- LayoutEngine.layoutWarnings. They now go through one WarnLogger shared by
- the visitor, execution contexts, annotater, layout, nodal analysis, BOM and
- export handlers. Each entry has a stage, a stable WarningCode, a message,
- an optional position and JSON-safe metadata.
- 
- - renderScript returns `warnings` (sorted by stage, deduplicated, ctx
- replaced by position); RenderError carries them when a stage fails
- - the CLI prints them grouped by stage via printWarnings, and sends error
- output to stderr
- - unplaced-pin warnings are collected after annotation so they use the
- final refdes, and are reported once per unit
- - reserve-failed refdes warnings are rewritten once the final refdes is
- known
- - new warnings: unknown part-condition key, BOM missing values and
- unplaced items, missing footprint on netlist export
- - remove ExecutionWarning, utils.printWarnings and the annotater's own
- warning list
- - add testWarnings.ts and warningsData fixtures

[aabc69a](https://github.com/circuitscript/circuitscript-ts/commit/aabc69aa3ad632e4bb1d0966a3ef8e03268afe03)Reduce the size of the HTML viewer output
- 
- Encode the embedded component data compactly: shorten property names,
- replace net entries with stubs, drop graphic entries and unneeded params,
- and intern source paths relative to the project directory. Files outside
- the project are reduced to their file name.
- 
- Remove svg.js attributes and identity transforms from the interactive SVG,
- move repeated text attributes into CSS classes for .html output, and
- minify the viewer bundle.
- 
- Move generateHtmlOutput into src/render/html.

[fb47ab5](https://github.com/circuitscript/circuitscript-ts/commit/fb47ab5632e5514d829579a7bb73b564dfd7e4d0)Track import handling per scope binding instead of per library
- 
- Move import handling and specific imports from ImportedLibrary into a
- per-scope LibraryBinding, so the same library can be imported
- differently in different scopes. Rename the handling modes to
- NamespaceImport, SpecificImport and WildCardImport.
- 
- Bindings are keyed by the file's basename and the latest import
- statement owns the name. A namespace import now takes the name from
- another library with the same basename, and a `from` import hides a
- namespace of the same name, instead of raising a mixed-import error.
- Accessing an attribute on a function reference is reported as an error.
- 
- Add import tests with new fixtures and update cache, parse and
- validate tests.

[4183188](https://github.com/circuitscript/circuitscript-ts/commit/4183188381a4e4689f6d623052e1f21fe9b677bb)Auto-number pin names with a {} placeholder
- 
- A {} in a pin name is replaced by a running number, so repeated
- supply pins no longer need hand-written suffixes:
- 
- pins:
- 1, 5, 9: "VDD_{}", "power_input"   # VDD_1, VDD_2, VDD_3
- 
- Each component keeps one counter per template string. It starts at 1,
- follows pin definition order and continues across unit: blocks. This
- works for pins: entries and for hpin/vpin names in a display: graphic;
- graphic labels and KiCad export show the numbered name.
- 
- - references use the final name; the base name ("VDD") does not resolve
- - more than one {} in a name is an error
- - a generated name that matches another pin's name, alt name or string
- pin id is an error, reported with the source location
- - the arrange validator checks against the numbered names; it also no
- longer records duplicate or array-valued pin names
- - a display graphic shared by several components is cloned per unit so
- each keeps its own labels
- - # and * stay literal, so names like CS# are unaffected
- 
- Add testPinNameTemplate.ts, render test script147 and a documentation
- section.

[c7e2fb2](https://github.com/circuitscript/circuitscript-ts/commit/c7e2fb224f818009bd5d9da347bdf3ed6840a52d)Add refdes and MPN label placement params for arrange components
- 
- Add refdes_offsetx/y, refdes_anchor, refdes_angle and the matching mpn_*
- params, which move, align and rotate the two labels of SymbolCustom.
- Angles must be multiples of 90.
- 
- In the KiCad export, the MPN of these components is now a visible MPN
- field at the label position instead of a text object. Field justification
- is stored untransformed, which corrects labels on rotated and flipped
- components. The placement params are not exported as properties or shown
- in the HTML inspector.

[9b749ac](https://github.com/circuitscript/circuitscript-ts/commit/9b749ac7509a561f24d36372c4264fa921afbf07)Resolve names through lexical scope chain with a separate built-in context
- 
- Builtin functions and the global document variable now live in a dedicated
- built-in ExecutionContext. Each context carries a scopeParentContext, and
- resolveVariable walks that chain instead of the execution stack, so
- functions see their defining scope rather than their caller's. Library
- imports resolve against the built-in context only.
- 
- - Reading an undefined name now raises "Name not found" (assignment LHS
- is exempt)
- - Add getBuiltInVariable() and use it for document lookups in pipeline,
- ngspice export, erc_set/erc_get and tests
- - handleEnterContext/enterNewChildContext take a params object
- - Scenario functions are linked into the built-in context
- - Module `contains` access and missing-contains errors report source
- context; symbol drawing defaults refdes to '?A'
- - script127 passes v5/gnd into sheetB explicitly, since callers' names
- are no longer visible

[5695b46](https://github.com/circuitscript/circuitscript-ts/commit/5695b4667e5f6ca1c4e27702190bd73e9c655558)Treat names assigned in a function body as local to that function
- 
- As in Python, a name assigned anywhere in a function body no longer falls
- back to an enclosing variable while it is unassigned; reading it raises
- "Name not found". This covers plain assignments and loop variables.
- 
- Locals are collected when the function is defined, by running
- SymbolValidatorVisitor over the body in a local-assignment-only mode that
- skips nested function definitions. They are stored on CFunctionEntry and
- copied to the scope of each call, where resolveVariable stops at a name
- listed as local instead of walking to the parent context.
- 
- - `a.b = v` and `a[i] = v` modify `a` and do not make it a local; they
- raise "Name not found" if `a` does not resolve
- - Unresolved references now carry their trailers
- - Add testLocalVariables.ts

[76884b1](https://github.com/circuitscript/circuitscript-ts/commit/76884b11dfe9c6ef5c40a45d77d00084b5f71c46)De-duplicate imports by resolved file path
- 
- Imports that reach the same file through different spellings ("lib",
- "./lib", "lib.cst") or from nested imports now load the file once.
- Each additional spelling binds the existing library to its name.
- 
- - Resolve import candidates relative to the importing file, then the
- default libs directory, shared by the resolver and the visitor
- - Strip a trailing .cst from the binding name and namespace
- - Record each scope's own import statements for the cache IR and bump
- the cache schema to 4
- - Cache and pipeline iterate libraries per resolved file instead of per
- scope binding
- - Validator binds the namespace name for namespace imports
- - Add import de-duplication tests and namespace validation tests

[e63e620](https://github.com/circuitscript/circuitscript-ts/commit/e63e620476d88b039a3f033d58c1bc3d986fd698)Warn on clashing refdes placeholders instead of erroring
- 
- A placeholder reused at a second site, or clashing with an explicit
- refdes, now produces a warning and the later site gets a fresh refdes.
- Track base refdes per context in ComponentAnnotater, drop the unused
- getIndexedFlatRefdes, make internal members private, and document the
- base/placeholder/indexed refdes terms.

[4476644](https://github.com/circuitscript/circuitscript-ts/commit/44766442e9592df2770ef92e9c4d8f53c9d62815)Skip unplaced resistors in nodal solve and add per-code warning handling
- 
- The nodal solver treats a resistor with place = false as an open
- circuit: a 0R no longer merges its nets and a nonzero resistor adds no
- conductance, in both the V2 and legacy matrix builders. resistance() and
- resistance_net() follow, since they reuse the solve's matrix. Resistors
- that only get place = false from a frame's place_default are not covered
- yet, because that default is applied after scenarios run.
- 
- WarnLogger takes an options object with per-code handling (Report or
- Silence), merged over DefaultWarningHandling. nodal-floating-nets is
- silenced by default. A silenced warning is still returned from add() but
- is not stored.
- 
- - add place = false tests to testNodalAnalysis.ts
- - add WarnLogger handling tests and the nodalFloatingNets.cst fixture

[c7f084b](https://github.com/circuitscript/circuitscript-ts/commit/c7f084b77e1833583924441c2e8a1b7621d4b893)Follow wires to find a bus's net label in KiCad export
- 
- Buses sharing a net through separate labels of the same name all
- resolved to the first matching label, so their pin labels were placed
- on one bus and the pins of the others were left unconnected. The export
- now walks the drawn wires from the __BUS pin to the label it is wired
- to. The wire to a bus pin label is also kept when the label itself is
- dropped as a duplicate.
- 
- Connecting a net label to a bus without a name now throws "Bus name is
- not defined". The visitor handles errors thrown as plain strings, so the
- message is reported at the connecting line.
- 
- - add render test script146 with two buses on same-named labels
- - add export test for per-bus pin labels and parse tests for unnamed
- buses

[33460a2](https://github.com/circuitscript/circuitscript-ts/commit/33460a2db2c57b85648e8a671d5d0889ed3c80cc)Give every sheet_Ax() revision and title parameters
- 
- sheet_A1() to sheet_A6() now take (revision = "V1", title = "Sheet
- title") and pass them to sheet_generator, which uses them in its
- params: block. These set the document-wide title block defaults, e.g.
- document.sheet_type = sheet_A4("R2", title="Power board"). Per-sheet
- ..revision and ..title still override them.
- 
- Previously only sheet_A6 accepted a revision, and it had no effect:
- assigning tmp_sheet.revision on a graphic value does not reach its
- params, so the title block always showed "Rev: V1".
- 
- - add script146 and render tests for defaults, per-sheet overrides and
- every sheet size
- - regenerate validation goldens for the changed std symbols

[e3627e8](https://github.com/circuitscript/circuitscript-ts/commit/e3627e8b7dbc22e3cf6caf6ebc14faff908937d4)Apply frame place_default during execution instead of after it
- 
- place_default was applied by a pass over the finished sequence in the
- pipeline, so scenarios and the nodal solver, which run during execution,
- never saw it. The active default is now tracked on the execution scope:
- set by ..place_default, saved and restored around frames, and inherited
- by function calls. It is applied on a component's first at/to, skipping
- nets, graphics, ports and components with an explicit place.
- 
- - remove applyFramePlaceDefaults and its pipeline/test calls
- - add nodal and scenario tests for a resistor unplaced only by its
- frame's place_default

[61a06a3](https://github.com/circuitscript/circuitscript-ts/commit/61a06a35fa26667b9c74af05e2e1147b2a5b91fc)Reuse PDF grid columns with &lt;use&gt; elements
- 
- The PDF dot grid wrote every dot of every column into path data, split
- into paths of at most 2000 dots. Columns with the same y range differ
- only in x, so write the first as a path and each later one as a &lt;use&gt;
- of it, offset with a translate transform. This keeps the PDF smaller
- and removes the need for the dot cap.
- 
- Add tests for the grid conversion, update the expected PDF hash and add
- the missing license header to the PDF render utils.

[aa94e51](https://github.com/circuitscript/circuitscript-ts/commit/aa94e513bbe0de7b5ffd2ae12e938c2db36f83ad)Hide Reference and exclude graphics from BOM and board in KiCad export
- 
- KiCad draws the instance reference when a symbol has no Reference
- property, so graphics and parts without a refdes label showed an
- unwanted designator. The export now writes a hidden Reference, matching
- the instance reference, for graphics and for any component whose refdes
- label is missing or empty. Graphic components are also written with
- in_bom and on_board set to no, in both lib_symbols and the placed symbol.
- 
- - set type "graphic" on std arrow_point(), so it no longer uses up a
- connector refdes number; update the script84 goldens to match
- - add V9 and V10 export tests for hidden and visible references

[b866d56](https://github.com/circuitscript/circuitscript-ts/commit/b866d569f58b4e1a1f547e89d374881b1608c28f)Add behavior_set builtin to replace a component's behavior
- 
- behavior_set(component, behavior) replaces a component's behavior
- after creation. It sets behaviorProp and removes any instance-level
- behavior param, which would otherwise take precedence in evaluate().
- It throws when called inside a scenario, including from a def or a
- behavior: block, because components are shared across scenarios and
- the change would leak into later ones.
- 
- behaviorProp and the createComponent behavior prop are now typed as
- ComponentBehavior. ClassComponent gains removeParam().
- 
- - add scenario script10 with goldens for both replacement cases
- - add error-path tests for argument count, argument types and calls
- inside a scenario

[9ca3417](https://github.com/circuitscript/circuitscript-ts/commit/9ca3417fe6be576813e6c79a0f9ef015d51f26f2)Export frame titles to KiCad schematics
- The border of a titled frame was exported but its title was not. Each
- title is now written as a sheet-level text object through the existing
- text() export code, so font size, bold, italic, color and justification
- follow the same rules. Titles of frames with border = 0 are exported
- too, as in the SVG output.
- 
- buildTextObject takes its UUID seed as an argument, and the seeds for
- text() and table components are unchanged.
- 
- - add export tests for frame title style, position, nesting, borderless
- and untitled frames, repeated function calls and multiple sheets

[db1c5f2](https://github.com/circuitscript/circuitscript-ts/commit/db1c5f279c1d27c59c965ff79cebb9acd7601730)Throw on undefined names and add defined() built-in
- 
- Reading an undeclared name or missing property now raises
- "Name not found" instead of evaluating to undefined. The new
- defined(x) built-in returns whether a name resolves, so scripts
- can test for names without triggering the error.
- 
- Also removes the unused resolveVariable2 from ExecutionContext.

[2020d33](https://github.com/circuitscript/circuitscript-ts/commit/2020d33108bd8b7afbbfdd3d4ccd9e3bd2d649c7)Replace placeholder token in unresolved reserve warnings
- 
- When an instance never gets a refdes, resolvePlaceholderWarnings now
- replaces the token with "(not assigned)" instead of leaving the raw
- %PLACEHOLDER% text in the warning. The doc comment now says to call it
- after refdes simplification, matching the visitor.
- 
- Add direct unit tests for resolvePlaceholderWarnings covering indexed
- and plain refdes, unassigned instances, multiple warnings, in-place
- updates, and repeat calls.

[7b6fbca](https://github.com/circuitscript/circuitscript-ts/commit/7b6fbca98298ba74c31865b41327348b25bb9fd1)Moved pdf specific method into render pdf utils

[7a71528](https://github.com/circuitscript/circuitscript-ts/commit/7a71528eab5ee527e38d27792aa39135cc29878f)Keep a library's imports private to that library
- 
- Library functions now see the libraries imported by their own file:
- ExecutionScope.copyTo also copies the libraries map into the context
- created for a library function call. Libraries imported inside a
- library are no longer merged into the importing scope, so they are
- not visible to the importer.
- 
- Add import tests for chained wildcard imports and namespace imports
- used inside a library (with and without the cache), for imports not
- leaking to the importer, and for library instances not being merged
- again on each library call.

[0695cd8](https://github.com/circuitscript/circuitscript-ts/commit/0695cd8e25d835a62e12e89fbe95b1f9aec1dd2e)Name the replacement placeholder in reserve-failure warnings
- 
- When a placeholder cannot be reserved, the warning now states which
- placeholder the component is given instead. ComponentAnnotater records
- warnings as typed objects carrying the instance, and the visitor fills
- in the placeholder once annotation has assigned the refdes.
- 
- Tests check the exact warning text in indexed and indexed-flat modes,
- that the named placeholder matches the assigned refdes, that the source
- comment is left unchanged, and that flat mode emits no reserve warning.

[9cf9906](https://github.com/circuitscript/circuitscript-ts/commit/9cf99066bacbc047deb373284c9cd96b17ee923f)Give later imports precedence when resolving library functions
- 
- When several imported libraries define the same function, the most
- recently imported one now wins. Add parse tests for import order,
- specific vs wildcard imports, and local definitions.

[3c87b35](https://github.com/circuitscript/circuitscript-ts/commit/3c87b352008a3e46748176d1167740249ca88ceb)Honour refdes placeholders in indexed-flat mode
- 
- In indexed-flat mode a placeholder such as `#= U3_` was ignored when the
- component was assigned and placed on the same line (`at a = comp():`).
- reservePlaceholder stored the base under the assignment context, while
- annotation looked it up under the graph context, so a new base was taken
- from the type counter instead (e.g. J1).
- 
- reservePlaceholder now uses the first graph reference, matching
- getAnnotation, and getIndexedFlatRefdes2 uses the placeholder base
- directly when a site has one, as indexed mode does.

[6851023](https://github.com/circuitscript/circuitscript-ts/commit/6851023fe08768c3c0646a041b791abb9f706a6b)Ignore graphics when finding signal nets in KiCad export
- 
- A text() or arrow_point() added to a bus net counted as a real component
- pin, so the net was treated as a signal net and the bus label and wire
- were kept in the export. buildSignalNetNames now skips components of
- type "graphic".
- 
- - add export tests for text() and arrow_point() on a bus net, text() on
- a bus net shared with a component pin, and text() on a net without a
- bus

[dc194f0](https://github.com/circuitscript/circuitscript-ts/commit/dc194f02b854eb0790f036c87ca829a3dda6cf89)Render PDF grid as round-dot segments instead of dashed lines
- 
- PDF viewers smear sub-pixel dashes into faint continuous lines. Rewrite
- each grid path as short zero-gap segments for PDF output so the dots stay
- crisp, and update the expected render hash.

[cfcdf47](https://github.com/circuitscript/circuitscript-ts/commit/cfcdf47b89c34c0723a03e93ed1a619ca99a9440)Skip indexed base refdes when assigning plain refdes
- 
- A plain component no longer takes a name held as an indexed base,
- either a loop base (R1 for R1_1, R1_2) or a reserved placeholder base.

[cda1c75](https://github.com/circuitscript/circuitscript-ts/commit/cda1c7531fbc7929ffff1c5de1cdb4a176508ce4)Add anchor parameter to std text()
- 
- text() accepts anchor="left" (default) or "right", passed through to
- the text graphic block. It is the last parameter so existing positional
- calls are unaffected. Adds render test script145 and updates the
- validation symbol-table goldens for the new parameter.

[a0b3c5a](https://github.com/circuitscript/circuitscript-ts/commit/a0b3c5a4b828c2e5679058de9224d1574df4d1ce)Report undefined method calls as function not found
- 
- The "Function not found" error was raised only when the first trailer of
- an unresolved reference was a call, so calls such as "foo.bar()" or
- "foo[0]()" passed without an error.
- 
- Check the last trailer instead, which also means "foo().bar" no longer
- raises this error. Add parse tests for both cases.

[e0f9f96](https://github.com/circuitscript/circuitscript-ts/commit/e0f9f96fe73f16df4728c3444116835960f0beef)Split PDF grid dots across multiple paths
- 
- PDF export failed on large schematics with "Getting bbox of element
- "svg" is not possible: RangeError: Maximum call stack size exceeded".
- The dotted PDF grid wrote every dot of a sheet into a single path, and
- svgdom's bbox spreads all segments of a path's d attribute into one
- call, which overflows the stack once the path is large enough.
- 
- Cap each grid path at 2000 dots and emit the rest as clones placed
- directly after the original. The drawn grid, sheet bounds and draw
- order are unchanged.

[834f7ab](https://github.com/circuitscript/circuitscript-ts/commit/834f7ab7a141efc8a1bc1cd27a1280d08bdbb16c)Read document from built-in context in hidden Reference export tests
- 
- The tests merged from fix/kicad-graphic-export looked up `document` in
- the scope's variables, but it now lives in the built-in context, so the
- lookup returned undefined and all 14 tests failed. Use
- getBuiltInVariable() like the other helpers in testExport.ts.

## [v0.13.1](https://github.com/circuitscript/circuitscript-ts/compare/v0.13.0...v0.13.1) - 2026-11-22

[78ff594](https://github.com/circuitscript/circuitscript-ts/commit/78ff59440ef78661e5d4cf3ec1ed0502de2725bb)Fix function and variable shadowing in the same scope
- 
- Assigning a variable now removes a function of the same name, and defining
- a function removes a variable of the same name. Variable lookup is
- resolved before functions so locals shadow outer functions. Calling a
- non-function reference throws 'Invalid function', and add on a function
- reports 'Function definition used for component'. Function values held
- in arrays or returned from calls are typed as functions.

[44ea563](https://github.com/circuitscript/circuitscript-ts/commit/44ea563431b6e947404043b10de5af45ffb1c3dd)Added revision as sheet/frame param

## [v0.13.0](https://github.com/circuitscript/circuitscript-ts/compare/v0.12.2...v0.13.0) - 2026-11-21

[eadc16b](https://github.com/circuitscript/circuitscript-ts/commit/eadc16b5def9e7c96a4bbe62477d894a9fcaa641)Split callable expression into namespaced and plain forms
- 
- Separate call_trailer and non_call_trailer in the grammar. A net
- namespace prefix now requires a trailing call, so it is parsed as a
- NamespacedCallable. Update the visitor, validator and semantic token
- visitor and regenerate the parser.

[84f1879](https://github.com/circuitscript/circuitscript-ts/commit/84f18799b47669c60c87516c9050cb09d13e383c)Split module calls into a separate callable rule
- 
- Move the namespaced call form out of callable_expr into module_callable_expr
- and allow it as a standalone expression with a trailing annotation comment.
- Update visitors, semantic tokens and validator for the new rule, and add
- tests for module without ports and wire continuation after module contains.

[39736c4](https://github.com/circuitscript/circuitscript-ts/commit/39736c45842e0ed81802fa45e9d53c3ee60f56cf)Replace net namespace prefix with @ decorator syntax
- 
- Module calls now use @/name@ style decorators. A trailing @ requests a
- component namespace; a bare @ creates only a component namespace without
- a net namespace. Annotation comments without a component namespace
- decorator are ignored with a warning. Update lexer, parser, visitors,
- regenerated ANTLR output and test scripts to the new syntax.

[ea354ff](https://github.com/circuitscript/circuitscript-ts/commit/ea354ff0c608ca44772464911419b3b57b50532c)Add component namespace to refdes for module instances
- 
- Support a '/*' net namespace form that generates a temporary namespace per
- call, and propagate a component namespace through execution contexts so
- components created inside modules get a prefixed refdes. ExecutionContext
- now takes an options object.

[ab3c026](https://github.com/circuitscript/circuitscript-ts/commit/ab3c0267c82611863e18cc46cbf1428a7a7032c4)Assign component namespaces from annotation comments on module calls
- 
- Parse the refdes annotation comment on module calls to get an explicit
- component namespace, and generate a unique temporary namespace when a
- wildcard net namespace is used. Pass the full component namespace through
- call trailers and expose namespace ctx links to the annotation visitor.
- 
- Track placeholder and explicit refdes bases in the annotater and update
- annotation tests.

[e92c8c3](https://github.com/circuitscript/circuitscript-ts/commit/e92c8c3f29727b93889d7535a5ebd1dac221c5da)Introduce structured RefDes class for reference designators
- 
- Replace string-based refdes handling with a RefDes object carrying
- prefix, id, indexes, placeholder depth, component namespace and unit
- suffix. Rename RefdesMode to RefdesAssignmentMode and update the
- annotater, BOM, export and layout code to use the new type. Add
- RefDes tests.

[93e527e](https://github.com/circuitscript/circuitscript-ts/commit/93e527ed5e8a664e8bf8f6a4c0dcf5b6147d6f97)Add indexed-flat refdes assignment with component namespaces
- 
- Assign a base refdes per call context and track index counters per
- namespaced prefix. Reuse the same component namespace for repeated calls
- from the same context and share the namespace id counter between nested
- executors with the same namespace. Rename existingSet to assignedRefdes
- and drop the unused existingRefDes list.

[e1d726a](https://github.com/circuitscript/circuitscript-ts/commit/e1d726a8cac50fec9f1e0a40fc131af621622235)Use namespace-qualified net keys for highlighting
- 
- Same-named nets in different namespaces previously shared a data-net key
- and highlighted together. Wire data-net attributes and pin metadata now
- carry a namespace-qualified netKey and netNamespace, and the viewer
- inspector shows the qualified name and highlights by key.

[fd89038](https://github.com/circuitscript/circuitscript-ts/commit/fd89038be22207c2dfa28fcdb78f87842d4a4e84)Add debug logging to component annotation
- 
- Route ComponentAnnotater logging through the visitor's logger to trace prefix selection, indexing strategy, namespace and final refdes assignment.

[2e5d4e3](https://github.com/circuitscript/circuitscript-ts/commit/2e5d4e3479c58a7ae78ccbbf2635ab8689c4b28f) changed default refdes assignment mode

## [v0.12.2](https://github.com/circuitscript/circuitscript-ts/compare/v0.12.1...v0.12.2) - 2026-11-15

[86de126](https://github.com/circuitscript/circuitscript-ts/commit/86de1260c52ae9c672fc7cd7e7dd9c3801ee7dc0)Add markdown command for graphic tables
- 
- Parse markdown tables inside table: blocks into header and row commands,
- with column alignment from the separator row. Expand {name} templates in
- cells from the graphic's params, falling back to scope locals.

[6c0d19f](https://github.com/circuitscript/circuitscript-ts/commit/6c0d19f753952a0a27c57797cde57efddffba65b)Use first graph reference for component source locations
- 
- Replace ctxReferences[0] with getFirstCtxReference in the refdes
- visitor, KiCad export, component metadata, tooltips and ERC so a
- component assigned outside a loop and used inside one is treated as a
- single instance. Add tests for annotation, getFirstCtxReference and
- net dumping via the CLI and renderScriptCustom. Update affected render
- SVG goldens.

[2e77bc5](https://github.com/circuitscript/circuitscript-ts/commit/2e77bc5ca6171dffb35929562561dacda9c8425b)Use first graph-related ctx reference for refdes annotation
- 
- Add ClassComponent.getFirstCtxReference to skip assignment references
- when choosing the replication point for refdes. Skip annotation of
- copied components, move CtxReference to types.ts, replace
- KeywordRefdesPrefix with ParamKeys.refdes_prefix, and print dumped nets
- from the CLI instead of the pipeline. Update render test scripts and
- golden outputs.

[45867d0](https://github.com/circuitscript/circuitscript-ts/commit/45867d05af2200ab3b4546748dfc9a1fde38db0c)Treat placeholder refdes outside loops as normal refdes with a warning
- 
- A placeholder refdes (e.g. R5_) on a component not used in an indexed
- context is assigned as a normal refdes and a warning suggests the
- corrected name. Annotation warnings are now printed from the pipeline,
- and refdes comment type is tracked to avoid rewriting existing comments.

## [v0.12.1](https://github.com/circuitscript/circuitscript-ts/compare/v0.12.0...v0.12.1) - 2026-11-14

[be11868](https://github.com/circuitscript/circuitscript-ts/commit/be11868bdf89e420185e8b90b2ebfa45e4e45b4e)Extract graphic-to-component conversion and use bare graphics in std lib
- 
- Move the graphic-to-component conversion into createComponentFromGraphics
- and use it for sheet type documents as well. Add a skip_default_pin param
- to suppress the implicit pin. Rewrite text, marker_point, no_connect and
- sheet_generator in std.cst to return bare graphics.

[a307b89](https://github.com/circuitscript/circuitscript-ts/commit/a307b896e24de53ddb33d730f5937e81b8351acb)Apply component flip after rotation
- 
- Symbols are now rotated first and then mirrored, matching KiCad, so a
- single flip combined with a 90/270 angle swaps direction compared to
- before. Add orient, groupOrient, flipDirection and preFlipAngle helpers
- and use them in symbol drawing, labels and the KiCad generator, which
- now maps flip x to mirror y and flip y to mirror x at every angle.
- Auto-orientation computes rotation from the pre-flip direction and
- keeps the user's flips.
- 
- Migrate script116 and script79 angles, regenerate script76, and add
- script136 render coverage plus KiCad placement tests.

[ad203a6](https://github.com/circuitscript/circuitscript-ts/commit/ad203a6ac84db898d9b756dc1e4aa2287fd09728)Replace marker params with component subtype property
- 
- Add a `subtype` property on components to mark text, table, no_connect
- and net label components, replacing the text_object, table_object,
- no_connect and is_label marker params/properties. Valid subtypes are
- validated per component type, and the old markers are rejected with a
- hint pointing to `subtype`.
- 
- ClassComponent exposes isTextObject, isTableObject, isNoConnect and
- isNetLabel getters, used by the KiCad export, output metadata and ERC.
- Generated instance names for text() and no_connect() no longer carry the
- trailing "-true" suffix, so affected net goldens were updated.

[dd9e78e](https://github.com/circuitscript/circuitscript-ts/commit/dd9e78e80ea599702eac9f05c2fd1f5a8fe4c94b)Allow bare graphics to be added directly as components
- 
- A graphic used in an add/to expression is now converted into a
- single-pin graphic component, reused across references. The graphic
- block accepts subtype and params commands, with subtype validated
- against the allowed graphic subtypes. Adds render, ERC and validation
- tests.

[e87f084](https://github.com/circuitscript/circuitscript-ts/commit/e87f08411f2ad09c84c2d55717a207b31e685226)Export KiCad symbol labels as lib_symbol text objects
- 
- Non-field labels (anything other than refdes/value) were emitted as
- Text_&lt;n&gt; properties on symbols. They are now written as (text ...) nodes
- inside the lib_symbol's _1_1 sub-unit, so they render as body text and
- move/rotate/mirror with the symbol. Placed instances only carry the
- Reference and Value properties.
- 
- Components with a definitionName now get a hash of their label text in
- the lib_symbol id, so instances with different text (e.g. LED colours)
- get separate lib_symbols while identical ones still share one.
- 
- Add tests for text objects, LED variants, resistors, supplies, newline
- escaping, and rotation/flip sharing a single lib_symbol.

[207af69](https://github.com/circuitscript/circuitscript-ts/commit/207af69522f0a6151439ec62112c26f6cdc33ef7)Extract wire orientation resolution into Geometry helper
- 
- Move the pin-to-wire-direction logic from execute.ts into
- Geometry.resolveWireOrientation and add exhaustive tests over pin angles,
- target directions and user flips.

[e1a3579](https://github.com/circuitscript/circuitscript-ts/commit/e1a35791fead48edc4c8d66d1872fe5cc0084ba9)Export text() components as KiCad text objects
- 
- Mark std text() with a text_object param and emit those components as
- sheet-level (text ...) nodes instead of placed symbols. Update the net
- goldens and export tests, and extend .gitignore.

[572432f](https://github.com/circuitscript/circuitscript-ts/commit/572432ff948f6b38008677e710445df80b12f910)Export table graphics as sheet-level KiCad lines and text
- 
- Components with the table_object parameter set to true are emitted as
- polylines and text nodes on the sheet instead of a placed symbol.
- buildFeature now accepts an optional sheet placement to produce
- Y-down, offset geometry with a uuid.

[b700272](https://github.com/circuitscript/circuitscript-ts/commit/b700272d255085ab2b199c4d4e58dac0461bf946)Export component parameters as hidden KiCad properties
- 
- Emit remaining component parameters as hidden custom fields, skipping
- internal ones and fields already exported as Reference, Value and
- Footprint. mpn maps to MPN, other names are capitalised.

[4b5a111](https://github.com/circuitscript/circuitscript-ts/commit/4b5a111fba0e4f1a94886f8bd5ee65b137016942)Expand param templates in KiCad and HTML exports
- 
- Move resolveValuesInTemplate into objects/paramTemplate.ts and share it
- between the BOM, KiCad property export and HTML component metadata, so
- strings like "RES {value} OHM {size}" resolve to their values in every
- output. Unknown placeholders are left unchanged.

[e2de59c](https://github.com/circuitscript/circuitscript-ts/commit/e2de59cdc4c349696467491229881712036d8881)Export numeric pin names as text in KiCad symbols
- 
- Numeric pin names were dropped and fell back to '~'. Convert NumericValue
- pin names to their display string and add a render test script covering
- numeric and mixed pin names.

[887c859](https://github.com/circuitscript/circuitscript-ts/commit/887c859d970887ea33afe49e727c13ac1190124c)Export value param as KiCad Value property
- 
- Stop excluding value, refdes and footprint from exported params and build the Reference/Value properties before the hidden custom fields. A value param is emitted as a hidden Value when no value label exists.

[2227826](https://github.com/circuitscript/circuitscript-ts/commit/2227826cff6379b96a2b8245b73fa272aee603c9)Flip on pin axis when reversing a component with user flips
- 
- When a 180 degree reversal is needed and the user has already flipped
- the component, flip along the pin's own axis if the user has not flipped
- it, so the user's flip stays visible. Fall back to a 180 rotation
- otherwise. Update affected render goldens.

[7ca2b92](https://github.com/circuitscript/circuitscript-ts/commit/7ca2b9295258e1aaed2005e0d8186a9aff2a2059)Remove unused functions

## [v0.12.0](https://github.com/circuitscript/circuitscript-ts/compare/v0.11.3...v0.12.0) - 2026-11-09

[1c4544e](https://github.com/circuitscript/circuitscript-ts/commit/1c4544ec297357f967bc91a246aa7e05be255729)Annotate refdes beside inline component creation in path commands
- 
- Allow an annotation comment after the create component colon, and place
- refdes annotations there for add, at and to expressions. Component refdes
- can now be set on an explicit component rather than only the current one.

[ca415b2](https://github.com/circuitscript/circuitscript-ts/commit/ca415b2e8f5efb16ab0129b25e89efe5b396f2bb)Add table command to graphic blocks
- 
- Add a table: command with header/row children that lowers into hline,
- vline and text commands. Supports col_widths, row_height, padding and
- text style keywords at table and row level.
- 
- Includes parser, visitor, semantic token and validator changes, tests,
- a render fixture and documentation.
- 
- Co-Authored-By: Claude Sonnet 5.5 &lt;noreply@anthropic.com&gt;

[3eff98b](https://github.com/circuitscript/circuitscript-ts/commit/3eff98b175dc022ab5fb7ece066467b3922c5a2f)Base unconnected pin and no_connect ERC checks on nets
- 
- Unconnected pin detection now looks at the net a pin belongs to instead of
- graph edges. A pin tied only to a supply or label counts as unconnected, and
- a no_connect on such a net clears it. Two physical pins on one labelled net
- are treated as connected. The no_connect-on-connected-pin rule shares the
- same net and physical pin data built in rules.ts.
- 
- Add ERC scripts 48-50 and tests for generated net handling when merging
- child scopes and for the NetMap counter.

[cc519f4](https://github.com/circuitscript/circuitscript-ts/commit/cc519f441f208709355f542fe1300af6035cb8b5)Remove non-null assertions and enforce the lint rule
- 
- Replace `!` assertions across src, viewer-ui and viewer with getOrThrow,
- assertDefined, local guards or optional chaining. Add the two helpers to
- src/utils.ts. The 48 remaining assertions carry eslint-disable comments
- with a stated invariant. Raise @typescript-eslint/no-non-null-assertion
- to error outside tests.
- 
- Failed lookups that previously raised a raw TypeError or passed undefined
- along now throw an Error with a short message.

[afffacb](https://github.com/circuitscript/circuitscript-ts/commit/afffacbe7ac8cb80e03481651cd9d030b55680d9)Patch svgdom to make PathSegmentArray.merge linear
- 
- PathSegmentArray.merge used concat(), copying the whole accumulator on
- every call and making getBBox() on a group with many children quadratic.
- Append in place instead.
- 
- Apply the patch via patch-package on install (prepare script) and add
- patch-package as a devDependency.

[73c99f9](https://github.com/circuitscript/circuitscript-ts/commit/73c99f9948121580b8cd435e20bfa32ce848b78c)Use per-site bases for indexed-flat refdes and split annotation file generation
- 
- Indexed-flat mode now assigns a separate base per loop/function site
- instead of sharing one base per component type. Placeholder annotations
- are deduplicated per placeholder so repeated runs stay stable.
- 
- Extract generateAnnotatedFiles from DefaultPostAnnotationCallback so
- annotated file contents can be computed without writing to disk, and
- export it from the package index.

[aa4f14a](https://github.com/circuitscript/circuitscript-ts/commit/aa4f14ad0d6dd8e2018988b69f868853fb069d82)Add refdes search with wildcard matching and click-to-center in viewer toolbar
- 
- Search box in the toolbar matches refdes by substring or */? wildcards,
- steps through results with Enter/Shift+Enter and arrow buttons, and
- centers the viewport on the selected component.

[072c54e](https://github.com/circuitscript/circuitscript-ts/commit/072c54e86982c881a73d3c220634bbafe5eedc00)Clean up ESLint errors and configuration
- 
- Ignore generated files (dist, antlr output, viewer bundle), add a test
- file override so __tests__ parses, and relax rules where the code
- intentionally deviates (unused args prefixed with _, @ts-expect-error
- with description, return-type annotations for typed expressions).
- 
- Source fixes: prefer-const, unnecessary regex escapes, non-breaking
- space in a comment, unused imports/locals and two dead private
- functions, stale @ts-ignore directives, and explicit return types on
- the remaining functions. No behavior changes; all 865 tests pass.

[f0da6d3](https://github.com/circuitscript/circuitscript-ts/commit/f0da6d3b778406442944780b46754237d432628b)Add place_default frame param to set default place state for components
- 
- Frames accept ..place_default = false to mark contained components as
- unplaced (excluded from BOM, flagged dnp in KiCad). Nested frames
- override and inherit; an explicit per-part place wins; nets, graphics
- and ports are skipped. Non-boolean values raise an error.

[b6f9362](https://github.com/circuitscript/circuitscript-ts/commit/b6f93622845f28876025fd88d85154de4a769029)Add refdes mode option with indexed-flat mode
- 
- Add RefdesMode (flat, indexed, indexed-flat) selectable via the
- --refdes-mode CLI option, the refdesMode script option, or the
- document.refdes_assignment parameter. Indexed-flat uses a single
- counter per prefix, giving R1_1, R1_2, R1_3 for components created
- in loops and functions. --no-indexed-refdes maps to flat mode and
- conflicts with other explicit modes.

[b2fb13d](https://github.com/circuitscript/circuitscript-ts/commit/b2fb13d98c730e510ba2cf448adafd325e4ab428)Honor erc_net_bridge when checking power nets for a source
- 
- The power_input without power_output check now treats nets joined by an
- erc_net_bridge component as one group, so a power_input net sourced
- through a bridge (including chained bridges) no longer reports no
- source. Adds getErcNetRoots and ERC test scripts 41-44. Also adds
- viewer search tests.

[7e8b43a](https://github.com/circuitscript/circuitscript-ts/commit/7e8b43a8a40908e2440e417fdbf5f059384eb2fd)Eliminate explicit any from src
- 
- Replace `any` with `unknown`, narrower types, or documented
- eslint-disable comments across the object model, visitors, builtins,
- execution and render/export code. Add a RuntimeValue union and type
- guards in objects/types.ts. BaseVisitor now extends
- CircuitScriptParserVisitor&lt;unknown&gt;. Type-only changes aside from the
- new guard helpers; tests and emitted behavior are unchanged.

[b7b1878](https://github.com/circuitscript/circuitscript-ts/commit/b7b1878f23f0b629986ea704599cfe4c717f4f55)Detect refdes clashes in annotation and report source locations
- 
- Error on duplicate explicit refdes, placeholders reused across functions,
- and placeholders that conflict with explicit refdes. Replace the 100-attempt
- limit when picking the next free refdes with an unbounded search, and skip
- simplifications that would collide with an existing refdes.

[9caea60](https://github.com/circuitscript/circuitscript-ts/commit/9caea602a6fd40274e7cf4335d72000454e46a60)Include source file path in ERC report items for imported files
- 
- Track the file in which each wire is created and resolve component locations to a file path, so ERC results from imported libraries show the originating file in CLI output.

[3763f81](https://github.com/circuitscript/circuitscript-ts/commit/3763f81148ad8d85263814e8ebbd020f68ee9aa3)Add KiCad root sheet for multi-sheet export and inline label font overrides
- 
- KiCad export now emits a root schematic with one hierarchical sheet block
- per child sheet. Sheet names come from the title, file names from the
- `name` param or the cleaned title, and duplicate or root-clashing file
- names raise a RenderError.
- 
- Label font_size and font_weight overrides are written as inline styles,
- since the class rule takes precedence over presentation attributes.

[cea2761](https://github.com/circuitscript/circuitscript-ts/commit/cea2761f8da56f6a91a0c8fb29775f0d57452e4e)Count only physical pins in no_connect on connected pin check
- 
- The check now counts physical pins per net instead of every pin, so
- net markers (supply, label), buses, ports, modules, graphics, internal
- path objects and bus pins no longer cause a no_connect to be flagged. A
- no_connect is reported only when its net has more than one physical pin,
- and at most once per net. Adds ERC test scripts 45 and 46.

[f8600f1](https://github.com/circuitscript/circuitscript-ts/commit/f8600f137b3defdec7e8f5032018a29a9cffbc41)Add font_size and color parameters to net, supply, label and text in std lib
- 
- net, supply and label accept font_size and color. text accepts color.
- An empty color keeps the default theme-aware label color. Adds render
- test script128 and updates validation symbol expectations.

[6d50993](https://github.com/circuitscript/circuitscript-ts/commit/6d50993a87914d0dd71365fcdd9f44c991afa616)Add --no-indexed-refdes flag to avoid indexed refdes names
- 
- Loop- and function-created components normally get indexed refdes
- (e.g. R2_1, R2_2). With --no-indexed-refdes they are assigned plain
- sequential refdes (R2, R3, ...) instead, and stale indexed placeholders
- in source are ignored. Source write-back skips loop/function instances
- when the flag is on and warns that their refdes may change between runs.
- 
- Co-Authored-By: Claude Sonnet 5.5 &lt;noreply@anthropic.com&gt;

[ac8d25c](https://github.com/circuitscript/circuitscript-ts/commit/ac8d25c61e81aa52a180b6292bff6df7819d8326)Show info-level ERC results sorted by severity and handle empty frames in refdes annotation

[88a4edd](https://github.com/circuitscript/circuitscript-ts/commit/88a4edda4f06fa293497c5ed028ba11337011d02)Add bom_exclude param to omit components from BOM and KiCad in_bom
- 
- Excluded parts are skipped in BOM generation and exported with in_bom
- set to no. Also add default size and footprint params to ind in std lib.

[85e5ea1](https://github.com/circuitscript/circuitscript-ts/commit/85e5ea1e91567a165d9047078dd5042041101e2e)Add configurable retry limit for renaming colliding generated nets
- 
- Replace the hardcoded 100-attempt loop with a limit carried on a new
- ExecutionSettings object (default 5000), exposed as the
- --max-net-rename-attempts CLI option and ScriptOptions.maxNetRenameAttempts.
- Exhausting the limit now throws a RuntimeExecutionError naming the flag.

[deb9629](https://github.com/circuitscript/circuitscript-ts/commit/deb96297fa6773bd73643d3b3b7a29a4081e6211)Add configurable retry limit for renaming colliding generated nets
- 
- Replace the hardcoded 100-attempt loop with a limit carried on a new
- ExecutionSettings object (default 5000), exposed as the
- --max-net-rename-attempts CLI option and ScriptOptions.maxNetRenameAttempts.
- Exhausting the limit now throws a RuntimeExecutionError naming the flag.

[a91d434](https://github.com/circuitscript/circuitscript-ts/commit/a91d434e45c5b037cebc13848629d655e40de335)Fix remaining ESLint warnings in tests
- 
- Remove unused variables and imports, tighten regexes and escapes, make
- test titles literal, and remove conditional expects. Replace explicit
- any in tests with real types or unknown. Recognise local expect*
- helpers in jest/expect-expect and delete a commented-out ERC test.

[32abc77](https://github.com/circuitscript/circuitscript-ts/commit/32abc77f1939443d610309d8364677600d4f78dd)Add qty column and display_name_qty/display_name_refdes options to BOM

[ebbb4b9](https://github.com/circuitscript/circuitscript-ts/commit/ebbb4b95be3c7704de2c7ca8aaa328c82bb206a1)Return BOM table and warnings from renderScriptCustom
- 
- Populate bomTable and bomWarnings on the render result whenever enableBom
- is set, without requiring a bomOutputPath. Console warnings and CSV
- writing remain limited to the export path. Add tests for the table
- return.

[506e151](https://github.com/circuitscript/circuitscript-ts/commit/506e1511d726647ae62e1c41943fb6b8c6176779)Drop leading slash from KiCad netlist net names and use invisible rect for hidden grid
- 
- KiCad netlist net names no longer start with the root namespace '/'.
- When gridStyle is none, draw a single transparent rect to preserve
- bounds instead of transparent grid lines that some PDF readers render.

[ffecb4a](https://github.com/circuitscript/circuitscript-ts/commit/ffecb4a60d8b3458e7444f42613f17b97eed4d01)Avoid generated net name collisions when merging child scope nets
- 
- Add GeneratedNetPrefix constant, track the net counter when child scope
- generated nets are merged into the parent, and retry renaming until the
- new name is unused.

[74063d3](https://github.com/circuitscript/circuitscript-ts/commit/74063d3b654e5acc5a230d77d830c2b372f9563e)Return resolved import filepaths from renderScript
- 
- Expose importedFiles on the render result, including direct and
- transitive imports, and populate it even when the render has errors.
- Add tests with import chain fixtures.

[e177b50](https://github.com/circuitscript/circuitscript-ts/commit/e177b50fa67ddd7876ee84d08da604e82fb5997d)Skip unused bbox in svg translate and gate disabled logging
- 
- svg.js translate() resolves its origin through getOrigin(), which defaults
- to 'center' and calls element.bbox() even though a translation never uses
- the origin. With svgdom the bbox of a large group walks every descendant,
- so translating a sheet group was a dominant render cost. Override
- Element.translate to pass a numeric origin; the transform matrix and SVG
- output are unchanged.
- 
- Also return early from ExecutionContext.log and BaseVisitor.log when the
- logger is disabled and the context is silent, and skip building the eager
- NetMap log strings in that case.

[453f277](https://github.com/circuitscript/circuitscript-ts/commit/453f27791d5915bfe1b2248e27f685ebd8e67695)Skip unused bbox in svg translate and gate disabled logging
- 
- svg.js translate() resolves its origin through getOrigin(), which defaults
- to 'center' and calls element.bbox() even though a translation never uses
- the origin. With svgdom the bbox of a large group walks every descendant,
- so translating a sheet group was a dominant render cost. Override
- Element.translate to pass a numeric origin; the transform matrix and SVG
- output are unchanged.
- 
- Also return early from ExecutionContext.log and BaseVisitor.log when the
- logger is disabled and the context is silent, and skip building the eager
- NetMap log strings in that case.

[a510265](https://github.com/circuitscript/circuitscript-ts/commit/a5102650135e2a812b825e8f155dc8a84b17fb83)Dedupe refdes annotations for components created inside loops
- 
- Record placeholder refdes in addedRefdesAnnotations so a loop body
- component is annotated once instead of on every iteration. Add tests
- for single, mixed, repeated and nested loop cases in indexed and
- indexed-flat modes.

[d357429](https://github.com/circuitscript/circuitscript-ts/commit/d35742928e5c0b302cdc8c2fa8874bfa88d44b40)Emit exclude_from_bom and dnp properties in KiCad netlist
- 
- Components with bom_exclude=true get an exclude_from_bom property and
- components with place=false get a dnp property in the generated .net file.

[8b646be](https://github.com/circuitscript/circuitscript-ts/commit/8b646becc34fc81960697be83b57a2f1b34b0e5e)Type unconnected-pins ERC items to clear remaining lint warnings

[fc807eb](https://github.com/circuitscript/circuitscript-ts/commit/fc807eb572c2adccb6d575b5e61d029b540688a4)Merge dev into lint-cleanup

[6fc4a4a](https://github.com/circuitscript/circuitscript-ts/commit/6fc4a4a96b75c6ae95a35a56edfcadb0131c7c22)Skip graphic components in unconnected pin ERC check
- 
- Text and other graphic components are not electrical parts, so they no longer produce unconnected pin results. Adds script47 test.

[ff079bd](https://github.com/circuitscript/circuitscript-ts/commit/ff079bd69f3a56750b9a1d2de4ac11960be943e2)Render URLs in inspector parameter values as links
- 
- Parameter values containing http(s) URLs are now clickable and open in a new tab.

[b9a1ac2](https://github.com/circuitscript/circuitscript-ts/commit/b9a1ac203c3ca88f674e6d8eb140a90b7a4e5822)Show source file label next to line number in viewer inspector panel
- 
- Add optional sourceFileLabel to ComponentMeta and FrameMeta, supplied by the host. The inspector shows 'Line N: label' when set, uses the full file path as the link tooltip, and wraps long text.

[c9f6cfb](https://github.com/circuitscript/circuitscript-ts/commit/c9f6cfb57e76027e61ba0e0eb59d804a675b2e13)Remove unused RuntimeValue import from BaseVisitor

## [v0.11.3](https://github.com/circuitscript/circuitscript-ts/compare/v0.11.2...v0.11.3) - 2026-10-18

[1fb5b77](https://github.com/circuitscript/circuitscript-ts/commit/1fb5b776ed033dc4ebbb3cb8f626f23e43212cc4)Track symbol usage inside for loops in validation
- 
- Visit the iterable and loop body in the symbol validator, reuse an
- existing symbol for loop variables, and skip break/continue so later
- statements are still validated. Fix array_set typo in script3 and update
- expected symbol tables. Add usage tracking tests.

[ea92eaf](https://github.com/circuitscript/circuitscript-ts/commit/ea92eaf75166e99f5335a3a4c326a50e3874562c)Track merged nets across child scopes and require resolvable modifier values
- 
- Record old-to-new net mappings in NetMap when nets are merged and carry
- them into the parent scope, so parent nets merged with higher priority
- child nets are updated even when different label instances are used.
- Remove the anchor special case in modifier handling and throw when a
- modifier value cannot be resolved. Add parse, render and validation
- test data.

[c67567a](https://github.com/circuitscript/circuitscript-ts/commit/c67567a808c9f02639962ca04e5b3e3db988577d)Fix undefined symbol handling for imported modules in validation
- 
- Set current file during validation, report file name on undefined symbols,
- use the executor namespace for imported function paths, and guard against
- missing symbols. Add validation test for imports and update render test
- scripts.

[05170be](https://github.com/circuitscript/circuitscript-ts/commit/05170bead406a46e94490df4c49756dd0b99af4c)Store merged net pairing in current scope when merging parent scope nets
- 
- When a net from a parent scope is merged with a higher priority net in a
- child scope, the updated component pin pairing is now stored as well.
- Adds parse and render tests for this case.

[6c0d4e9](https://github.com/circuitscript/circuitscript-ts/commit/6c0d4e9c69dc17a14b9c9fd8c2892621059f41f7)Reset current frame id after a sheet block exits
- 
- Sheet blocks left currentFrameId set after exiting, so later statements
- could attach to the closed frame. Add script127 render test covering a
- sheet defined from an imported function.

[6b2ffdc](https://github.com/circuitscript/circuitscript-ts/commit/6b2ffdca05961bcb41f7d7391f331e3265b18871)Export grammar keywords and AllPinTypes from the library index
- 
- Add keywords.ts deriving the reserved word list from the lexer's literal
- names, plus the lexer alternatives that have no single literal.

[6ce7ea6](https://github.com/circuitscript/circuitscript-ts/commit/6ce7ea622685ac8e3afc56f4fe4b07a345eaf5d3) updated label in std library

[09bf295](https://github.com/circuitscript/circuitscript-ts/commit/09bf295021424562b0328d36c52c0abc80207eed) removed error for blank sheet

## [v0.11.2](https://github.com/circuitscript/circuitscript-ts/compare/v0.11.1...v0.11.2) - 2026-10-12

[b1aefa5](https://github.com/circuitscript/circuitscript-ts/commit/b1aefa597b205638369d331246abcd56824b2968)Fix PDF output for wrapped sheet groups and class/attribute style conflicts
- 
- Find sheet groups by id so the font wrapper group is not paginated as a
- sheet, and carry the wrapper's font settings onto each per-sheet canvas.
- Merge default class styles under explicit presentation attributes before
- PDF conversion so class rules no longer override attributes such as
- fill="none" in svg-to-pdfkit.

## [v0.11.1](https://github.com/circuitscript/circuitscript-ts/compare/v0.11.0...v0.11.1) - 2026-10-12

[6f002be](https://github.com/circuitscript/circuitscript-ts/commit/6f002be7a3a9e90cd35c70f5cc74fcd025626c2e) updated label component in std library

## [v0.11.0](https://github.com/circuitscript/circuitscript-ts/compare/v0.10.7...v0.11.0) - 2026-10-12

[3053176](https://github.com/circuitscript/circuitscript-ts/commit/30531763cad159c873891553ff2bfb68cf2d4e39)Support if/else in graphic blocks and add arrow option to label
- 
- Add GraphicIfExpr to the grammar and visitor so graphic blocks can
- branch on conditions. The std label component now takes an arrow
- ("in" or "out") and defaults to right anchor. Update golden nets,
- SVGs and validation expectations.

[c3b8229](https://github.com/circuitscript/circuitscript-ts/commit/c3b8229be9630523b60c47a9af4589b4cb60e321)Add pre: block in graphic definitions for local assignments
- 
- Allow data statements (assignments, calls, control flow) inside a
- graphic block via a named pre: block so later graphic commands can use
- the computed values. Adds the grammar rule, visitor handling, arrow
- label offset support in symbol drawing, and render/validate tests.

[d5b4681](https://github.com/circuitscript/circuitscript-ts/commit/d5b4681a90c4348c604d12ad8b47a8f3de3d2d09)Allow bare at: block that continues from the current component
- 
- Make the component expression optional in at_component_expr so that
- 'at:' reuses the current component. Regenerate the parser and add
- parse and render tests.

[f605cd4](https://github.com/circuitscript/circuitscript-ts/commit/f605cd4924947ef157edfec950e63d459d4b3ad8)Add title, row/column and layout modifiers to frame and sheet headers
- 
- Frame and sheet headers now accept an optional title expression followed
- by modifier identifiers. row/column set the direction parameter, and
- layout (frame only) defaults border and padding to 0. Unknown, duplicate
- or conflicting modifiers report errors. Includes semantic token and
- validation support, plus parse, render and golden-file tests.

[328dae8](https://github.com/circuitscript/circuitscript-ts/commit/328dae87578f5840f9905d5cf6dca939b4a2dcd5)Export buses as net labels in KiCad schematic output
- 
- Bus symbols are no longer emitted. Each connected bus pin gets a net
- label placed at the wire end, with justify following label angle. Adds
- bus fixtures (script113-117) and export tests.

[fb78766](https://github.com/circuitscript/circuitscript-ts/commit/fb78766fba57e6693644b2415792b85f76785a4d)Allow multi-line array literals
- 
- Track bracket nesting in the lexer so newlines inside [] do not emit
- NEWLINE or indentation tokens. Add parse tests for multi-line, nested,
- indexed and unterminated arrays.

[c8dc444](https://github.com/circuitscript/circuitscript-ts/commit/c8dc444f1237d6b52e4f2c6ed7df71a0fe33d18f)Add bus refdes annotation tests and update bus net golden files
- 
- Bus components are covered by annotation tests: no refdes is assigned and
- other components are unaffected. Net and SVG golden outputs for bus scripts
- are regenerated with the new net naming.

[58bd40d](https://github.com/circuitscript/circuitscript-ts/commit/58bd40d428189a6fc1cf52d3940247babd67255c)Validate graphic bodies for undefined symbols
- 
- Visit graphic expression blocks in the symbol validator, declare for-loop
- variables, and treat the first argument of the pin command as a bare pin id.
- Move pre: block tests to testParse and add validation tests.

[55466df](https://github.com/circuitscript/circuitscript-ts/commit/55466dfbb60809635784bd4fc2c5420462c17ea2)Draw components after wires so symbols render on top
- 
- Move the component drawing loop after wire and junction drawing in
- generateSVGChild. Update golden SVGs and the render hash accordingly.

[650e5b3](https://github.com/circuitscript/circuitscript-ts/commit/650e5b3ba491564228b19f30d71ca1cbcc780b6d)Fix else if / else branch evaluation in graphic blocks
- 
- Each else if branch now evaluates its own condition and returns its own
- commands, instead of reusing the block of the outer if. Add script110
- and a test covering if, else if and else branches in graphic blocks.

[e16f62d](https://github.com/circuitscript/circuitscript-ts/commit/e16f62d1358f649b11d3824a8689eced63ab282e)Support net labels connected to buses
- 
- Allow a bus to be wired to a net label that is tied to another bus.
- Bus compatibility is checked and pins are merged through the bus
- component stored on the net. Add render test script104.

[d814b27](https://github.com/circuitscript/circuitscript-ts/commit/d814b27341513f0fdcac2f3c64da0ad7945f71c2) added tests

[52fc96d](https://github.com/circuitscript/circuitscript-ts/commit/52fc96d96e81c4ebefb400477ddde18a91a5d9fd)Add pins_match builtin to find component pins by name pattern
- 
- Matches pin names and alt names by substring, with * as a wildcard.
- Regex metacharacters in the pattern are treated literally. Returns the
- primary names of matching pins.

[dc86dbc](https://github.com/circuitscript/circuitscript-ts/commit/dc86dbc55e085cf3809f18936b71e05ed09261c5)Support array concatenation with + and reject arrays in other arithmetic operators
- 
- Array + array returns a new array without mutating the operands.
- Using arrays with -, *, / or % now raises an 'Invalid operands' error
- instead of an internal conversion error.

[790f37a](https://github.com/circuitscript/circuitscript-ts/commit/790f37a791981d463ad4c0930948fbcf461c2d02)Name nets from bus labels and bus names
- 
- Connecting a net label to a bus now names the bus pin nets as
- &lt;label&gt;.&lt;bus name&gt;.&lt;pin&gt;. Buses accept a name property stored as
- bus_name. Unlabeled nets on buses include the bus name and pin in
- their refdes-based net name.

[f1b4529](https://github.com/circuitscript/circuitscript-ts/commit/f1b45294cbbc8f13a3183c9ab15a068b18708e4d)Export no_connect() and dnc() as KiCad no_connect markers
- 
- Graphic components flagged no_connect are emitted as (no_connect (at x y))
- tokens at the component origin instead of library symbols. Filled shapes now
- use background fill unless the fill is none, and the unused path import is
- removed. Adds a KiCad export test using script112.cst.
- 
- Co-Authored-By: Claude Sonnet 5.5 &lt;noreply@anthropic.com&gt;

[f40ea78](https://github.com/circuitscript/circuitscript-ts/commit/f40ea78b1ab291e656005cdf6991df6a6d091136)Add bidirectional io arrow option to label and adjust arrow size
- 
- Add render test script111 for label direction arrows.

[aad44da](https://github.com/circuitscript/circuitscript-ts/commit/aad44da55dc74571dc2510394359f8b20cf44ecb)Name new bus pin nets from parent net, bus name and pin id

[a2e4c3b](https://github.com/circuitscript/circuitscript-ts/commit/a2e4c3b7c1bbc92b4e0ba96f0f95f137c04d678e)Make inspector source line clickable to navigate to source
- 
- Add optional navigateToSource to PreviewTransport and render the
- source line in the inspector panel as a link when the host provides it.

[7ecb2a6](https://github.com/circuitscript/circuitscript-ts/commit/7ecb2a61dbb39dd1b614acf4017c86f8f07e4511)Fix bus label connection when the label is created before the bus
- 
- Mark the label net as a bus net when it is first connected to a bus component, and add render test script105.

[56f073a](https://github.com/circuitscript/circuitscript-ts/commit/56f073ab6314ce7e76f55dd238c00d0ff986019d)Suppress pin type ERC warnings for lone pins marked no_connect
- 
- The std no_connect symbol declares its pin as passive, so detect it via
- the no_connect param. A net is skipped only when a single pin sits on it
- alongside the marker; shared nets are still checked.

[b5c9d2b](https://github.com/circuitscript/circuitscript-ts/commit/b5c9d2b0946f263fb76613a6f3a65e9d4245660e)Return pin ids from pins_match instead of pin names

[dde97dc](https://github.com/circuitscript/circuitscript-ts/commit/dde97dc5e15ab576701ce7f3b1efdfb4cbb2f76d) changed size of bus name

[050c1e6](https://github.com/circuitscript/circuitscript-ts/commit/050c1e6d4c4ab7a58804ec190ea63cc474c7236d)Highlight nets across all sheets in the viewer
- 
- Net keys no longer include the sheet index, so selecting a net
- highlights its wires on every sheet.

[40ef017](https://github.com/circuitscript/circuitscript-ts/commit/40ef017883ef012bc328d5d7f772d655ab9f3ec4) fixed multiline text for kicad sch output

[946473e](https://github.com/circuitscript/circuitscript-ts/commit/946473ebbe2fc13d9a8bfb495b4c970eadc7a9cb) added check for null pin net in bus pins

## [v0.10.7](https://github.com/circuitscript/circuitscript-ts/compare/v0.10.6...v0.10.7) - 2026-09-28

[08256a2](https://github.com/circuitscript/circuitscript-ts/commit/08256a253bfc1b8ccd22b01b0d3d003fe43d898b) minor fix

## [v0.10.6](https://github.com/circuitscript/circuitscript-ts/compare/v0.10.5...v0.10.6) - 2026-09-28

[2fb6d13](https://github.com/circuitscript/circuitscript-ts/commit/2fb6d138002c20dbe3294355807bfdf9bdc8dfa0)Support explicit spacing slots in bus pin definitions
- 
- Allow [N] entries in a bus pins list to skip N grid positions, letting
- pin spacing be controlled explicitly instead of always being sequential.

## [v0.10.5](https://github.com/circuitscript/circuitscript-ts/compare/v0.10.4...v0.10.5) - 2026-09-14

[86613ac](https://github.com/circuitscript/circuitscript-ts/commit/86613ac25366bd45add1caaa2672c8f985f95815)Rewrite HTML viewer as a Preact-based app
- 
- Replace the hand-rolled viewer.js/viewer.css with a viewer-ui package
- (Preact components for inspector panel, toolbar, viewport, zoom/pan)
- bundled via esbuild into viewer/generated/viewer.js. Update build
- scripts, eslint overrides, and license check config for the new
- viewer-ui and viewer .tsx sources.
- 
- Co-Authored-By: Claude Sonnet 5 &lt;noreply@anthropic.com&gt;

[a458958](https://github.com/circuitscript/circuitscript-ts/commit/a4589580ef38655dfdfbe6b45229d8b532bc2cd6)Add frame metadata and click-to-highlight support to interactive viewer
- 
- Rename generateComponentMetadata.ts to generateOutputMetadata.ts and add
- generateFrameMetadata, exposing titled frame bounds/source location as
- window.__CS_FRAMES__ alongside components. The viewer can now select a
- frame title to highlight its bounding box and show source info.

[d6959d4](https://github.com/circuitscript/circuitscript-ts/commit/d6959d4a8a34399d48dcb2f2ff7ae2b16bc6d02a)Add sourceLine/sourceFile to component metadata
- 
- Tracks the first statement that referenced a component (via ctxReferences[0]) so the interactive HTML viewer can map components back to source, distinguishing clones created by copyProp.
- 
- Co-Authored-By: Claude Sonnet 5 &lt;noreply@anthropic.com&gt;

[5a8a8ab](https://github.com/circuitscript/circuitscript-ts/commit/5a8a8abe3a2ca8d6a9c1e30a206837179f60b627)Fix erc_net_bridge default and clean up viewer instance panel
- 
- - Only set erc_net_bridge when explicitly specified so it doesn't override an unset default
- - Show source line instead of instance ID in the viewer panel, and change frame highlight color
- 
- Co-Authored-By: Claude Sonnet 5 &lt;noreply@anthropic.com&gt;

## [v0.10.4](https://github.com/circuitscript/circuitscript-ts/compare/v0.10.3...v0.10.4) - 2026-09-01

[c56bd60](https://github.com/circuitscript/circuitscript-ts/commit/c56bd60858035ba289fc57aaa62aa4457d6e5b94)Add erc_net_bridge component property, dedup copied drivers in pin-type ERC
- 
- erc_net_bridge lets a 2-pin component (e.g. a jumper or ferrite bead)
- merge the nets on either side for ERC purposes without electrically
- joining them at layout time. Pin-type ERC now also dedups drivers that
- originate from the same copied component instance so repeated labels
- or power symbols aren't flagged as separate conflicting drivers.

## [v0.10.3](https://github.com/circuitscript/circuitscript-ts/compare/v0.10.2...v0.10.3) - 2026-08-29

[0f0d40e](https://github.com/circuitscript/circuitscript-ts/commit/0f0d40e06e467ffd2145a444a7e5e6cbf03dc88b)Standardize script-facing keyword params to snake_case
- 
- fontSize, flipX/flipY, followWireOrientation, and portType are now
- font_size, flipx/flipy, follow_wire_orientation, and port_type across
- the grammar surface, std library, and rendering code.

[4c7da7f](https://github.com/circuitscript/circuitscript-ts/commit/4c7da7f9d7c83ee26a44fa6e602e7f8887e9c9e8)Support keyword and default function arguments
- 
- Function calls can now mix positional/keyword arguments in any order,
- use default parameter values, and pass components as arguments.
- Validates missing, unknown, duplicate, and misordered arguments with
- clear errors.

[5547451](https://github.com/circuitscript/circuitscript-ts/commit/5547451da58789a9a1a3f6d55b6d738001315162)Add data-svg outputReturnType to renderScript
- 
- Returns the interactive SVG string plus componentMeta via outputExtra
- without wrapping it in the full HTML viewer.

[e31f7af](https://github.com/circuitscript/circuitscript-ts/commit/e31f7afdde78486fabf5cd55fb42527ee61f1635)Merge interactive markup into single render pass instead of a second pass
- 
- renderSheetsToSVG now returns metadata describing interactive-only
- elements (component ids, data-net attributes, synthetic highlights)
- instead of taking an interactiveAttributes flag and re-rendering.
- applyInteractiveMarkup() applies that metadata to the same canvas
- used for plain SVG/PDF output, with clonePlainCanvas() used to keep
- the plain output unaffected.

[9e0c8a1](https://github.com/circuitscript/circuitscript-ts/commit/9e0c8a1b16d976bf3fe9d47451f7ac52c8afca42)Speed up pipeline startup and numeric arithmetic
- 
- Addresses five profiled hot spots. Output is unchanged: all SVG and
- netlist results are byte-identical to before, and PDF output matches
- apart from its (already nondeterministic) creation timestamp.
- 
- Load pdfkit on demand
- pdfkit was imported at module scope in pipeline.ts but is only used
- for .pdf output. It pulls in fontkit, brotli, png-js and restructure -
- 199 of the 346 module files loaded by a plain SVG run. Loading it
- inside the .pdf branch cuts module load from 238ms to 123ms.
- 
- Enable the V8 compile cache
- Every CLI invocation recompiled the whole module graph. Turning on
- node:module's compile cache reuses the previous run's bytecode. It has
- to be active before the expensive requires run, hence the separate
- module imported first from main.ts. Node 22.1+; older runtimes and the
- ESM build simply skip it.
- 
- Skip layout when nothing downstream needs it
- Netlist handlers run in the beforeRender phase and write their output
- straight from the visitor, never touching the laid-out sheets. Layout
- still ran unconditionally afterwards and the result was discarded.
- It is now guarded on whether any output path, ERC pass, or requested
- return type actually consumes it.
- 
- Stop round-tripping big.js values through float64
- The free-function operators built operands with new Big(v.toNumber()),
- converting Big -&gt; number -&gt; string -&gt; Big. That is 7x slower than
- operating on the stored Big, and silently drops the arbitrary
- precision big.js exists to preserve. The NumericValue methods already
- did this correctly; the operators now match. PercentageValue and
- WrappedNumber gain toBigNumber() so the whole NumberOperatorType union
- supports it.
- 
- Memoize NumericValue.toBigNumber()
- It allocated a Big and did a multiply on every call while sitting on
- the hot path of every arithmetic operation. valuePart and prefixPart
- are only assigned in the constructor, so the scaled value is stable.
- 
- Measured on script84.cst, median of 9 runs:
- svg output  1570ms -&gt; 1398ms  (-11%)
- net output  1416ms -&gt; 1056ms  (-25%)
- pdf output  1977ms -&gt; 1874ms  (-5%)

[70f69d3](https://github.com/circuitscript/circuitscript-ts/commit/70f69d32334fc0c59d6af5fbebe0f0f3bfdbf444)Add textwrap_dedent and strip builtins, apply to text() content
- 
- Also fixes semantic tokens for annotation comments and allows validateScript to accept a custom error listener.

[4e7b6a0](https://github.com/circuitscript/circuitscript-ts/commit/4e7b6a04dc2860e1cc5262edb26547fc00b0dc09)Support returning HTML output via renderScript
- 
- Adds outputReturnType option to select whether renderScript returns
- the SVG or interactive HTML string, replacing the SVG-only svgOutput
- field with a generic outputReturn.

[8e5c7ce](https://github.com/circuitscript/circuitscript-ts/commit/8e5c7cecf80a1d16be6b05693e2b58e7f5288a17)Avoid re-reading import files during resolution
- 
- resolveAllImportFilepaths now returns file contents alongside
- resolved paths, so resolveImportsAndLoad reuses them instead of
- reading each file from disk a second time.

[6a4c5cb](https://github.com/circuitscript/circuitscript-ts/commit/6a4c5cb9c630c6fbcc28a42c2622c3472382175c)Skip logger work when dump-data output is not requested
- 
- Logger.add() and construction did unconditional string formatting and
- array pushes even when nothing consumed the logs. Gate logging behind
- an enabled flag tied to the dumpData pipeline option.

[d3bd404](https://github.com/circuitscript/circuitscript-ts/commit/d3bd404a84a5b3a1a549fabd4ef548671d0e25f2)Fix text measurement cache key to use resolved font family
- 
- Cache was keying on the caller's requested fontFamily even though
- fontFamily is always forced to defaultFont, fragmenting the cache
- with duplicate entries for identical measurements.

## [v0.10.2](https://github.com/circuitscript/circuitscript-ts/compare/v0.10.1...v0.10.2) - 2026-08-23

[20896f1](https://github.com/circuitscript/circuitscript-ts/commit/20896f1c4f8f54fbf0aec6aee24cf1fd099332f2)Add interactive HTML viewer output format
- 
- Generates a standalone HTML file embedding the rendered SVG with a
- pan/zoom viewport and a click-to-inspect side panel showing component
- pins, nets, and parameters.

[e517de7](https://github.com/circuitscript/circuitscript-ts/commit/e517de7a0b1aa9cb98684293d3fbb90499559409)Add HTML validation output with symbol/token annotations
- 
- Resolve behavior/scenario builtin functions and trailer data expressions
- during symbol validation, and support -o html on the validate CLI to
- render an annotated HTML view of a script with hover tooltips for
- token types and symbol definitions.

[38dc524](https://github.com/circuitscript/circuitscript-ts/commit/38dc524ef33163dabf7ab3e54023a2234d4995da)Add net highlighting and click-to-navigate to HTML viewer
- 
- Render a separate interactive SVG pass with per-net data attributes
- so clicking a net name in the panel highlights all its wires/junctions.
- Also fixes label position mutation across render passes, sorts pin
- listings numerically, and suppresses net names on no-connect nets.

[9990e0a](https://github.com/circuitscript/circuitscript-ts/commit/9990e0a9f6c0d515156a0b1850a83922f9dceb69)Add zoom controls and version hint to HTML viewer
- 
- Adds zoom in/out/fit buttons and a usage hint overlay showing the
- CircuitScript version to the interactive HTML output.

[6563e7b](https://github.com/circuitscript/circuitscript-ts/commit/6563e7b6219bdc5d2acec2264596ece5b0610f0b)Document supported output formats in CLI help text
- 
- Lists the file extensions (svg, pdf, kicad_sch, net, cir) that select
- output format when specifying an output path.

## [v0.10.1](https://github.com/circuitscript/circuitscript-ts/compare/v0.10.0...v0.10.1) - 2026-08-20

[3cbbe6e](https://github.com/circuitscript/circuitscript-ts/commit/3cbbe6e3d4921f035aeef1bcf472bc3f8d364338)Allow top-level expressions and optional state titles in behavior blocks
- 
- Behavior blocks can now mix plain assignments/calls/flow control alongside
- state: conditions, and state: accepts an optional title before the
- condition expression. Update grammar, visitor, and behavior evaluation
- accordingly, and simplify scenario test scripts that no longer need a
- bare state: wrapper for unconditional behavior.

[c6b3290](https://github.com/circuitscript/circuitscript-ts/commit/c6b3290fd69d7434a4b2d44d57135c208132c428)Move HighImpedanceValue into NumericValue and propagate it through arithmetic and comparisons
- 
- Relocates the Hi-Z sentinel out of behavior.ts to avoid a circular import,
- adds NaN-like semantics so arithmetic operators and comparisons propagate
- or short-circuit on Hi-Z operands instead of throwing.

[591ae50](https://github.com/circuitscript/circuitscript-ts/commit/591ae50e0119d1a4c95a1331cfb388f972a0b422)Resolve scenario and component pin nets through parent execution contexts
- 
- Fixes scenario functions (set_voltage, evaluate, resistance, etc.) and
- net lookups losing access to the active scenario/net data when called
- from nested function contexts. Also fixes && short-circuit evaluation
- skipping its right-hand side and adds a missing space before line
- position info in error messages.

[fb4dc9f](https://github.com/circuitscript/circuitscript-ts/commit/fb4dc9fd8e2f6e42763263fc45096dfc8eb441fd)Reuse a shared HighImpedanceValue instance instead of allocating new ones

## [v0.10.0](https://github.com/circuitscript/circuitscript-ts/compare/v0.9.4...v0.10.0) - 2026-08-18

[4ba06f9](https://github.com/circuitscript/circuitscript-ts/commit/4ba06f9984ac698cdebd0049c18a3bf16e5c2542)Add behavior states and scenario-based nodal voltage analysis
- 
- Introduces behavior blocks for components (is_high/is_low/is_z conditions)
- and a scenario evaluation system with set_voltage/voltage/short/expect
- builtins backed by a new nodal analysis solver (src/render/nodal-analysis.ts).
- Also refactors builtin method argument handling to consistently use
- getPositionParams instead of indexing raw param tuples.

[6b5721d](https://github.com/circuitscript/circuitscript-ts/commit/6b5721d6961ebd4142086af42a5f238d9378a718)Extract net tracking into NetMap and add golden net test data
- 
- Moves component-pin/net bookkeeping out of ExecutionScope and
- ExecutionContext into a dedicated NetMap class. Render tests now
- assert against golden .cst.net files in addition to SVG output, and
- regenerate-tests writes these net dumps alongside the SVGs.

[9657392](https://github.com/circuitscript/circuitscript-ts/commit/96573929c1a86177911ef656ec2b1e3821576dc6)Add pull conditions, net voltage sources, and default behavior states
- 
- - set_pull() creates virtual pull-up/down resistors between pins
- - set_net_voltage() lets scenarios pin a net's voltage directly
- - Behavior states without a condition now act as a default/fallback
- applied alongside matched states instead of always requiring one
- - Rework nodal-analysis net grouping to use graphlib-based connectivity
- and synthetic node ids instead of Net.toString() for group identity
- - Reset the net map from a clone each solver iteration so pull resistors
- and other per-iteration changes don't accumulate across iterations
- - Distinguish evaluate()-time errors from assertion failures in scenario
- result reporting
- - Add script4/5/6 scenario golden-file tests

[cb68ba7](https://github.com/circuitscript/circuitscript-ts/commit/cb68ba728302655d744a74ba27ac033720a2add5)Add named scenarios with pass/fail results and scenario-scoped errors
- 
- - Support optional description expression on scenario declarations
- - Track scenario results (pass/fail with error location) and print a summary after execution
- - Add ScenarioRuntimeError so expect/evaluate failures surface with source position instead of aborting the run
- - Reject nested scenarios
- - Refactor ComponentBehavior to use the visitor directly instead of callback params
- - Rename getLinePositionAsString's "at " prefix into a separate getLinePositionAsAtString helper

[15b3c7a](https://github.com/circuitscript/circuitscript-ts/commit/15b3c7ad3ce0d399ca5f5de9a5827a7ea5ead231)Rework scenario nodal analysis to an iterative solver with voltage branch and drive constraints
- 
- Replace the single-pass voltageStates map with separate sourceVoltages/solvedVoltages maps, add set_voltage_diff, drive, and short-as-branch-constraint support, and iterate evaluate() to convergence so behaviors like conducting diodes settle correctly.

[d54c77a](https://github.com/circuitscript/circuitscript-ts/commit/d54c77a0ef9f5c4eadbb485cbc9c7c3c34538e01)Add resistance() and resistance_net() scenario builtins
- 
- Cache the conductance matrix from the final nodal-analysis solve on
- Scenario so driving-point resistance can be computed for a net without
- rebuilding the matrix. Also adds voltage_net() and refactors pin/component
- argument resolution shared by voltage()/resistance() into a helper.

[4adc8db](https://github.com/circuitscript/circuitscript-ts/commit/4adc8db458e9fe63af0cba973ad73a2bc137a9d2)Add golden-file tests for scenario evaluation results
- 
- Extract formatScenarioResults() from ParserVisitor and Scenario into a
- shared helper, expose scenario results through the render pipeline and
- regenerate-tests script, and add testScenario.ts with SVG and results
- golden fixtures.

[d731630](https://github.com/circuitscript/circuitscript-ts/commit/d7316301877aa3bdfad8153ecac4424c37ed9ad3)Fix net namespace resolution for computed/string expressions and undeclared identifiers
- 
- Previously computed namespaces like /("ch" + i) or variable-held strings
- could silently collapse onto shared/undefined nets; now they resolve
- correctly and non-string expressions throw with source position info.

[d26ec69](https://github.com/circuitscript/circuitscript-ts/commit/d26ec6905e4ac4c71b92038af46c00bfc72a9eda)Add support for chained comparison expressions (e.g. 1 &lt; 2 &lt; 3)

[d684075](https://github.com/circuitscript/circuitscript-ts/commit/d6840759e047b17970bd39dd442c41eaf8003492)Scope scenario state into a Scenario object and register scenario functions per-scenario
- 
- Extracts scenario-related state (voltage states, current component,
- virtual counter, evaluate flag) from ExecutionScope into a new
- Scenario class. Scenario functions (set_voltage, evaluate, expect,
- etc.) are now linked/unlinked around scenario execution instead of
- being registered globally alongside other built-ins.
- 
- Also renames builtInMethods/linkBuiltInMethods to
- builtInFunctions/linkBuiltInFunctions for clarity.

[2af8230](https://github.com/circuitscript/circuitscript-ts/commit/2af8230334c33299642e00c3cdf53e9bc0aabf25)Set process exit code on CLI failures and fix cache bypass when updating source
- 
- Make main.ts set process.exitCode = 1 on syntax errors, ERC errors, and
- scenario evaluation failures so CI and scripts can detect failures. Also
- bypass reading/importing from cache when updateSource is set so the full
- context loads, while still allowing the cache to be written.

[2295b7a](https://github.com/circuitscript/circuitscript-ts/commit/2295b7a1c9ba4653d9a7694ebe1b8e327ea76066)Access NetMap directly instead of through ExecutionScope wrapper methods

[4713ae7](https://github.com/circuitscript/circuitscript-ts/commit/4713ae7dba66c18657242fae040eb1b2215d2fb5)Fix chained comparison short-circuit propagation and add drive constraint modification support
- 
- Chained comparisons like 1 &lt; 2 &lt; 3 &lt; 1 &lt; 5 could incorrectly evaluate
- to true when an interior link short-circuited to false but the result
- was later coerced back to a number. Also adds drive_modify to let
- scenarios persist additional drive constraints across the reset that
- happens each solver iteration.

[f8f939e](https://github.com/circuitscript/circuitscript-ts/commit/f8f939e41d7d07a1ffd51eb7bb5bd95c5f191c76)Warn on unknown frame/sheet property names instead of silently dropping them
- 
- Typos like ..widht or ..dirction were previously ignored without feedback.

[38ff401](https://github.com/circuitscript/circuitscript-ts/commit/38ff401dd22f76fe05f1fe465525a77b1ab52273)Allow instance-level behavior param to override class behavior in scenarios
- 
- Adds script9 scenario test covering an LED instance overriding its
- class behavior to set a fixed voltage drop.

[567bb28](https://github.com/circuitscript/circuitscript-ts/commit/567bb28936e66c9de4f33d92cd102417ffa53c62)Simplify range checks in scenario test scripts using chained comparisons

## [v0.9.4](https://github.com/circuitscript/circuitscript-ts/compare/v0.9.3...v0.9.4) - 2026-08-04

[0e59942](https://github.com/circuitscript/circuitscript-ts/commit/0e59942486dcd1f835df941aa68fe1c1cf13745a)Propagate tolerance through numeric operators
- 
- Add worst-case tolerance propagation for add/sub/mul/div/neg/roundDp in NumericValue, and a toDisplayString helper on PercentageValue.

[c984451](https://github.com/circuitscript/circuitscript-ts/commit/c984451e50aa81649ac449985dd9fa8296df8dcd)Support referencing pins by name in arrange property
- 
- Arrange entries can now match a pin by name in addition to pin id,
- resolved before duplicate removal so id/name references to the same
- pin are correctly flagged as duplicates. An arrange entry matching
- neither a pin id nor name now raises a hard error instead of being
- silently dropped with a warning.

[ff29605](https://github.com/circuitscript/circuitscript-ts/commit/ff2960555928e2c91c6194368a13832fa5cae3e8)Add percentage arithmetic support in NumberOperator
- 
- Support percentage operands in multiply/divide/add/subtract/modulus
- operations, tolerance values on NumericValue (e.g. 10k +- 5%), and
- proper string parsing/formatting for PercentageValue.

## [v0.9.3](https://github.com/circuitscript/circuitscript-ts/compare/v0.9.2...v0.9.3) - 2026-07-29

[c584a37](https://github.com/circuitscript/circuitscript-ts/commit/c584a371dadeada6e400ff9605cf650f083c5d5e)Support named var= custom color hooks for symbol graphics
- 
- Extends the existing dark= light/dark color pairs on fill/line_color/
- text_color with an optional var= name, compiling to a shared
- var(--cs-&lt;name&gt;) CSS custom property instead of an inline
- light-dark(). Colliding var names must share the same light/dark
- pair; colliding with a built-in theme variable name throws.
- 
- Rejects the old ambiguous bare two-positional-value color syntax
- (e.g. line_color: "#ccc", "#333") with a clear error directing to
- dark=/var=.
- 
- Resolves themed colors down to their light literal for KiCad export
- (no light/dark concept there) and for PDF export, which post-
- processes the rendered SVG to strip any light-dark()/var(--cs-*)
- that survived, since svg-to-pdfkit understands neither construct.

[f66765e](https://github.com/circuitscript/circuitscript-ts/commit/f66765ea49090b1c7db50b34be7fd001be3db33f)Fix multi-line text rendering using tspan elements
- 
- Switch from plain() to text() for label rendering so that multi-line
- strings (separated by newlines) are measured and rendered correctly
- via SVG tspans, instead of collapsing onto a single line. Move the
- white-space: pre rule to a text tspan CSS rule to match.
- 
- Also corrects the debug label-bounds rectangle to use non-negated
- bounds coordinates.
- 
- Add script93.cst regression test covering multi-line text with blank
- and indented lines, and update golden SVG fixtures.

[6c9ed8b](https://github.com/circuitscript/circuitscript-ts/commit/6c9ed8bb47cf8995971ffb37308bb619de860de8)Fix port label bounds and text baseline calculation
- 
- Extract dominant baseline resolution into shared resolveDominantBaseline
- helper used by both draw_symbols and sizing, fixing inconsistent
- baseline mapping between text measurement and rendering. Correct port
- polygon debug bounds to reflect actual drawn shape, apply light-dark
- color resolution to overridden text fill, and tag sheet frame groups
- with a sheet class.

## [v0.9.2](https://github.com/circuitscript/circuitscript-ts/compare/v0.9.1...v0.9.2) - 2026-07-25

[ab4b109](https://github.com/circuitscript/circuitscript-ts/commit/ab4b109a389b2730c2f4e4b868946d8006f9a218)Use shared CSS classes for SVG output and support dark mode
- 
- Wires, junctions, pins, and their labels now render with class-based
- styling instead of inline attributes on every element, reducing SVG
- output size. Colors still at their default (not customized by the
- document) follow prefers-color-scheme: dark via CSS variables.
- 
- PDF export resolves each element's final attributes explicitly, since
- svg-to-pdfkit doesn't follow standard CSS class/style precedence.

[7a43195](https://github.com/circuitscript/circuitscript-ts/commit/7a43195a653d10413346b8e0f9051a61bb54664a)Add ngspice netlist export for circuit simulation
- 
- Adds a new NgSpiceNetListOutputHandler that generates .cir SPICE
- netlists from the parsed circuit graph, covering two-terminal
- passives (res/cap/ind/diode) and a sim voltage source component.
- Components can now carry sim properties (diode sim_model override,
- voltage source waveform), and the document exposes a sim.title /
- sim.analysis block for netlist headers.

[71e36ea](https://github.com/circuitscript/circuitscript-ts/commit/71e36ea468ceb935dcb73fbc31ca8312663f11cf)Support light-dark line colors for custom symbol graphics
- 
- - Allow line_color to accept a [light, dark] pair, rendered via CSS
- light-dark() for graphic paths and pins
- - Apply style overrides as a single style attribute instead of
- el.css() to work around an svgdom bug that mangles CSS functions
- - Set color-scheme on the root canvas group so light-dark() resolves
- - Throw when a sheet has no placed components instead of silently
- producing an empty layout

[079be80](https://github.com/circuitscript/circuitscript-ts/commit/079be80d06abbcc21847e441af095b341318c1cd)Fix font attributes not applying to text bbox calculation
- 
- Font family, size and weight need to be set as presentation attributes
- on text elements since class-based values are not available during
- bbox calculation. Also wrap sheets in a group with the default font
- family set.

[aae80c5](https://github.com/circuitscript/circuitscript-ts/commit/aae80c5c77d9c2fbeacc1540e78d7338da722d17)Add graphicPolygon CSS class for themed closed-polygon fills
- 
- Change default body color to white/black for light/dark themes and
- give closed polygons their own shared CSS class so their fill follows
- the theme instead of being hardcoded.

[2a8c76a](https://github.com/circuitscript/circuitscript-ts/commit/2a8c76a84fbe64024802904cbe38af222947aa05)Extend shared CSS class system to frame borders

[4c23b54](https://github.com/circuitscript/circuitscript-ts/commit/4c23b5434a59223836342fc09a350a2418508d60)Use plain text nodes instead of tspan-wrapped text for SVG labels

[30ed5aa](https://github.com/circuitscript/circuitscript-ts/commit/30ed5aa25b9cc378dabefb68aff6d602e9ffcc12)Support light-dark fill colors for custom symbol graphics

## [v0.9.1](https://github.com/circuitscript/circuitscript-ts/compare/v0.9.0...v0.9.1) - 2026-07-11

[1357979](https://github.com/circuitscript/circuitscript-ts/commit/135797979199db74f69c7190b0afc186152639f4)Sort BOM rows and merge component params within groups

## [v0.9.0](https://github.com/circuitscript/circuitscript-ts/compare/v0.8.13...v0.9.0) - 2026-07-08

[7a45e8d](https://github.com/circuitscript/circuitscript-ts/commit/7a45e8d1858796b23277049801f9076b551b190a)Add bus wire/net support
- 
- Adds create bus definitions with a new grammar rule, bus pin type,
- bus net linking with matching-pin validation, and dedicated bus wire
- line width/junction size styling. Also adds natural pin id ordering
- (comparePinIds) used for default pin selection and pin iteration, and
- fixes default pin selection to use the component's actual default pin
- instead of always assuming pin 1.

[9863cb5](https://github.com/circuitscript/circuitscript-ts/commit/9863cb56c371a4bfa3548fa433c72eb5914e8e00)Add net_get builtin and cursor-based forms for pin_set_type/pin_get_type/has_pin
- 
- Move pin_set_type, pin_get_type, and has_pin from plain function
- implementations into createFunction handlers so they can accept
- variable arity: no-arg/cursor form, component+pin form, and the
- original explicit form. Add net_get to look up the net attached to
- a component pin or the current cursor pin.
- 
- Add corresponding inline script tests and a dedicated
- testBuiltinMethods.ts suite, migrated out of testParse.ts.

[f87123a](https://github.com/circuitscript/circuitscript-ts/commit/f87123a7051d4b6cbe2b7c91e0cbcac7af8f7fd1)Improve error context for operator and graphic expression evaluation
- 
- - Add checkValueUndefined guards in comparison, multiply, and add
- expression visitors so undefined operands throw with source context
- - Replace raw string throws in unary operator with contextual errors
- - Wrap symbol graphic command parsing in try/catch to attach context
- - Parameterize arrow_point symbol with offset params in std.cst
- - Add runScriptExpectError helper and tests covering error cases

[7731b60](https://github.com/circuitscript/circuitscript-ts/commit/7731b60a7d80b486e117aa90de2409ee0239d814)Support numeric pin counts and up/down style for bus creation
- 
- Bus creation now accepts a plain pin count in addition to a pin id list, and a style property to draw the bus pointing up or down. Adds distinct bus wire/junction coloring and adjusts default bus wire width.

## [v0.8.13](https://github.com/circuitscript/circuitscript-ts/compare/v0.8.12...v0.8.13) - 2026-06-29

[cfde558](https://github.com/circuitscript/circuitscript-ts/commit/cfde5587a75a2db2047456a4b6dfc688dd2a36e4)Support multiple pin keys in at block and property expressions
- 
- Allow comma-separated pin identifiers in at block pin expressions and
- property key expressions, enabling syntax like `1,2,3: no_connect()`
- to apply the same block to multiple pins at once.

[1188d29](https://github.com/circuitscript/circuitscript-ts/commit/1188d29a40891195e9f1c2439622172e451052f2)Add string literal syntax for point expressions
- 
- - point expressions now accept string literals: point "name"
- - to/at expressions resolve string literals as point references
- - add validation for point ids: alphanumeric and underscores only
- - update test scripts to use string syntax
- - add test script88 for dynamic point names via string concatenation
- - remove unused atPointBlock and toPointBlock methods

## [v0.8.12](https://github.com/circuitscript/circuitscript-ts/compare/v0.8.11...v0.8.12) - 2026-06-15

## [v0.8.11](https://github.com/circuitscript/circuitscript-ts/compare/v0.8.10...v0.8.11) - 2026-06-15

[e9610e0](https://github.com/circuitscript/circuitscript-ts/commit/e9610e0ceb637d95e406ef435eb50285c3e0752f)Enhance BOM generation with unplaced item tracking and missing value reporting
- 
- - Add BomGenerationResult type exposing bom rows, unplacedItems, and missingValues
- - Respect place=false property to exclude components from BOM output
- - Track components with missing column values grouped by missing key combinations
- - Add verbose mode to print warnings and totals to console in pipeline
- - Fix groupComponents to validate group_by keys are present in columns
- - Fix ComponentMatchConditions to handle numeric value comparison against NumericValue
- - Change missing BOM values from empty string to null
- - Add test scripts (script3–5) and expected outputs for new BOM behaviors

[d1f2494](https://github.com/circuitscript/circuitscript-ts/commit/d1f2494ec0e5ede13dfb2b1674128b44325f9e66)Fix false positive ERC warning when power_input drives an input pin
- 
- A net with `input` pins driven by a `power_input` pin was incorrectly
- flagged as PIN-TYPE-INPUT-UNDRIVEN. Adds the check for a `power_input`
- driver so the violation is only raised when the net has no signal-level
- or power-level driver. Covers the fix with two new ERC test cases.

## [v0.8.10](https://github.com/circuitscript/circuitscript-ts/compare/v0.8.9...v0.8.10) - 2026-06-06

[9b7aad5](https://github.com/circuitscript/circuitscript-ts/commit/9b7aad52e3187a6a22e0cfb6754bd258e8768aea)Add filesystem utility methods to NodeScriptEnvironment
- 
- Expose tmpdir, mkdtempSync, readdirSync, readFileSync, and rmSync through
- the environment interface to support temporary directory operations.

## [v0.8.9](https://github.com/circuitscript/circuitscript-ts/compare/v0.8.8...v0.8.9) - 2026-06-06

[5eaddbd](https://github.com/circuitscript/circuitscript-ts/commit/5eaddbd90621f6c6fc4b554582645d321c5fa060)Allow .. (last object reference) as function call arguments
- 
- Adds data_expr_with_doubledot grammar rule so .. can appear as positional
- or keyword argument values in function calls, with visitor support and tests.

## [v0.8.8](https://github.com/circuitscript/circuitscript-ts/compare/v0.8.7...v0.8.8) - 2026-06-04

[eea68ff](https://github.com/circuitscript/circuitscript-ts/commit/eea68ff2d2a3da426e74cdee4d0753c01f27161e)Fix pin order independence in getNextPinAfter by sorting pins before lookup
- 
- Ensures that the pin traversal order in getNextPinAfter is deterministic
- and based on pin ID sort order, not insertion order — so pin declaration
- order in component definitions does not affect which pin is selected next.
- 
- Adds test case (script85) with two diode variants whose pin order differs.

[3853fb8](https://github.com/circuitscript/circuitscript-ts/commit/3853fb8244ca972cbea105099b98ce82cacb05f6)Expose ERC results in renderScriptCustom return value
- 
- - Add ercResults field to RenderScriptReturn type
- - Export ERCReportItem and KiCadSchOutputHandler from public API
- - Add render test for pin order declaration independence

## [v0.8.7](https://github.com/circuitscript/circuitscript-ts/compare/v0.8.6...v0.8.7) - 2026-06-04

## [v0.8.6](https://github.com/circuitscript/circuitscript-ts/compare/v0.8.5...v0.8.6) - 2026-06-04

[4bb068b](https://github.com/circuitscript/circuitscript-ts/commit/4bb068bb4765d6e6b0457e2371d2daef9abf8a70)Allow per-rule ERC severity overrides via document.rules
- 
- Extract ERC enums and defaults into severity-defaults.ts, expose
- document.rules on the global document object so scripts can override
- individual rule severities at the schematic level.

## [v0.8.5](https://github.com/circuitscript/circuitscript-ts/compare/v0.8.4...v0.8.5) - 2026-06-03

[037d652](https://github.com/circuitscript/circuitscript-ts/commit/037d652e2a4a4a3422f58c0e5aa2c480bdbb1b64)Add pin-type ERC rules for signal compatibility checking
- 
- Introduces a new pin-type-erc module with five rules: multiple output pins on same net, undriven input pins, passive-only nets, bidirectional pins on power nets, and signal outputs driving power_input directly. Adds Info severity level and updates test scripts 5–15 to use the new inline pin declaration syntax, with new test cases 16–21 covering all new rules.
- 
- Co-Authored-By: Weihao &lt;mail@weihao.dev&gt;

[7fcac7e](https://github.com/circuitscript/circuitscript-ts/commit/7fcac7e2b644f7ac1de8c461c3b60b649adcbe8d) updated test generation script

## [v0.8.4](https://github.com/circuitscript/circuitscript-ts/compare/v0.8.3...v0.8.4) - 2026-06-01

[ebfba9f](https://github.com/circuitscript/circuitscript-ts/commit/ebfba9f03b17a89c3efc5af9824c58b8a4e59c5f)Refine POWER-NET-MULTIPLE-OUTPUTS to ignore same-named and unplaced pins
- 
- Skip power_output pins that share the same pin name on the same component
- (treating them as internally connected) and filter out components with
- place=false before flagging multiple-output conflicts.

[c27a8de](https://github.com/circuitscript/circuitscript-ts/commit/c27a8de05edf701d23402553e32ff98d7d2ad584)Add severity levels to ERC rules and filter off rules from output
- 
- Introduces ERCSeverity enum (error/warning/off) and a per-rule severity
- table. Rules marked 'off' are filtered from results; CLI output now
- groups findings by error/warning count. Updates test golden files to
- include the new severity field.

[6f19de9](https://github.com/circuitscript/circuitscript-ts/commit/6f19de9414bc0c813ca328e3c36bf00281574938)Remove POWER-NET-NO-REFERENCE ERC rule
- 
- This rule flagged power nets with power_input pins but no power_reference, which produced too many false positives in practice.

[788441a](https://github.com/circuitscript/circuitscript-ts/commit/788441a5b264708d159e18caed0eb4976a456169)Fix property assignment on frame objects
- 
- Set lastObjectReference when creating a frame so that subsequent property
- assignments (`.key = value`) resolve to the frame rather than falling back
- to an incorrect frame-index lookup. Also allows Frame as a valid type for
- lastObjectReference in ExecutionScope.
- 
- Updates ERC test expectation for script5 to remove false-positive warnings
- on unnamed nets that were filtered by the recent severity/rules changes.

## [v0.8.3](https://github.com/circuitscript/circuitscript-ts/compare/v0.8.2...v0.8.3) - 2026-06-01

[64a3e57](https://github.com/circuitscript/circuitscript-ts/commit/64a3e57ed03f6acfc690b409aed2b67567bbd0c3)Fix for-loop variable binding when iterating with a single variable
- 
- When only one loop variable is specified, assign the whole item (including arrays) directly rather than unpacking it. This allows enumerate() results to be captured as [index, value] pairs when using a single variable.

## [v0.8.2](https://github.com/circuitscript/circuitscript-ts/compare/v0.8.1...v0.8.2) - 2026-05-30

[f870db8](https://github.com/circuitscript/circuitscript-ts/commit/f870db83278e9d73b6dd6e49027bd06650f7585b)Refactor create keywords into compound lexer tokens
- 
- Replace separate Create/Component/Graphic/Module tokens with compound CreateComponent/CreateGraphic/CreateModule tokens to simplify parsing and semantic token handling. Generalize lastComponentReference to lastObjectReference to also track Net objects, and add support for parameter assignment on Net objects via trailer syntax.

[7da42cb](https://github.com/circuitscript/circuitscript-ts/commit/7da42cb4da9e90f8b7911ea678f1c90936b4181a)Add netclass creation syntax with 'create netclass' keyword
- 
- Introduces a new 'create netclass:' block syntax for defining net classes
- with properties (name, color, line_width, highlight, etc.), replacing the
- previous procedural assignment approach.

[474542c](https://github.com/circuitscript/circuitscript-ts/commit/474542c4b2a8e034be534f26db4564e5f84ef056)Update std.cst to use pin_only shorthand, add str() builtin, and add comprehensive std render test
- 
- - Replace all display_id=false, display_name=false pairs in std.cst with pin_only=true shorthand
- - Add str() builtin method for converting values to strings, used in conn_single_row and conn_double_rows
- - Replace toString() calls with str() in connector definitions
- - Improve cgnd() symbol: larger size, accept net_name parameter, match dgnd proportions
- - Improve marker_point() symbol size for better visibility
- - Simplify xtal crystal symbol with cleaner rectangular design
- - Default mpn parameter to "" instead of "?" in MOSFET components
- - Add script84.cst test covering all std.cst components with golden SVG
- - Move script35.cst to correct position in render test list

[773e10a](https://github.com/circuitscript/circuitscript-ts/commit/773e10aa61e34296a9bf3dcc2edb09a3928d49f0)Change pin declaration syntax: pin name before type, passive as default
- 
- Pin declarations now use `pin_num: "name", "type"` order instead of
- `pin_num: "type", "name"`, and the type argument can be omitted when
- the pin type is passive. Updated std.cst, hpin/vpin/pin graphic
- commands, visitor parsing, and all affected test golden files.

[f33c617](https://github.com/circuitscript/circuitscript-ts/commit/f33c6173336eab85be40cfc757200e4ec9bcbea2) Fix ERC messages to handle components without refdes assigned
-  Fix lastObjectReference tracking for NetClass double-dot property assignment
-  Default net highlight color to net color when only highlightWidth is set
-  Add test cases and golden files for the above fixes

[9fd7d74](https://github.com/circuitscript/circuitscript-ts/commit/9fd7d7419258ade963f178cc2ae1b92182506b60) Improve ERC power net error reporting: use first copy instance for better source locations
-  Remove net_class def from std.cst and net_class builtin registration
-  Update ERC test golden files to reflect improved source positions
-  Fix pipeline ERC output to handle null start positions

[25b0422](https://github.com/circuitscript/circuitscript-ts/commit/25b0422becdd6e07ef87673dd9fd28e81a351880)Add pin type short-form aliases and fix IndexOf check in hpin/vpin parsing
- 
-  Add normalizePinType() to PinTypes.ts: maps power_in, power_out, power_ref, nc to canonical forms
-  Apply normalization in visitor.ts for hpin/vpin graphic commands and pin statement declarations
-  Apply normalization in builtinMethods.ts pin_set_type builtin
-  Fix AllPinTypes.indexOf() check: was truthy for index 0, now correctly checks !== -1
-  Add render test script83.cst with golden SVG covering all three short-form usage paths

[6fab820](https://github.com/circuitscript/circuitscript-ts/commit/6fab8202a0dfc07ed5fe44ae3ec573f025681123)Add pin_only=true shorthand for hpin/vpin to hide pin id and name
- 
- Equivalent to setting display_id=false and display_name=false together.
- Updates script35 test to verify the new shorthand against the explicit form.

[fe228f0](https://github.com/circuitscript/circuitscript-ts/commit/fe228f0fb8c9fd42682e8a3dbd25921314b799ca) Refactor Net class: rename params to parameters, add setParam/setNestedParam methods
-  Update callers in BaseVisitor, execute.ts, and layout.ts to use new API
-  Remove temporary net_class builtin from builtinMethods.ts

[b710ace](https://github.com/circuitscript/circuitscript-ts/commit/b710aceb121b11f5f27826a2fa02ba993ff47a0c) temp builtin method for net class

## [v0.8.1](https://github.com/circuitscript/circuitscript-ts/compare/v0.8.0...v0.8.1) - 2026-05-27

[9f073db](https://github.com/circuitscript/circuitscript-ts/commit/9f073dbd75cdb64292cb9005a54e94548f63c03d)Add backslash line continuation support to lexer
- 
- Introduces LINE_CONTINUATION token in the ANTLR lexer grammar that skips backslash-newline sequences, enabling multi-line expressions. Adds five test cases covering expressions, conditions, chained continuations, and function call arguments.

[136954b](https://github.com/circuitscript/circuitscript-ts/commit/136954bb5fe0b1a11434c46f53193beec70ff8ba) refactored std.cst to use backslash line continuation for long lines
-  updated ERC test expected line numbers to match std.cst changes
-  removed stale annotated test data file

[4cf5bd4](https://github.com/circuitscript/circuitscript-ts/commit/4cf5bd42f9dccf74477d533ec7b672a8f3662f75) updated for github ci

[a2b1288](https://github.com/circuitscript/circuitscript-ts/commit/a2b1288c22f90db9be1b63c40589eb07b6698c93) updated github ci action versions
-  removed dry run flag

[519c031](https://github.com/circuitscript/circuitscript-ts/commit/519c03153fb759c27b818da304707e8322e114ae) updated ci and package

## [v0.8.0](https://github.com/circuitscript/circuitscript-ts/compare/v0.7.4...v0.8.0) - 2026-05-11

[209bd24](https://github.com/circuitscript/circuitscript-ts/commit/209bd24235a8278c2ef55b685b373bd572ecc138)Add power net ERC rules and extend pin type handling
- 
- Introduces a new power-net ERC module with rules covering power symbol
- conflicts, missing sources/references, unused nets, and unconnected
- power pins. Extends the ERC rule set, updates unconnected-pin detection
- to emit targeted power-specific violations, and allows null-start tokens
- for schematic-level report items.

[51415db](https://github.com/circuitscript/circuitscript-ts/commit/51415db5689e0afb69351b9f8f1cbe96d8223b10)Require pin types as string literals in pin declarations
- 
- Pin types (passive, power, input, output, etc.) are now specified as
- quoted strings in hpin/vpin/pin graphics commands and component pin
- definitions. Updated visitor, BaseVisitor, and draw_symbols to handle
- the new syntax, and migrated std.cst and all test fixtures accordingly.

[705cf9e](https://github.com/circuitscript/circuitscript-ts/commit/705cf9e123ea8dd3d6ac29831716521e244866db)Add ERC test cases for power net rules
- 
- Add test scripts and expected results for power pin validation rules: unnamed power nets, missing source/reference, multiple outputs, name conflicts, and ambiguous reference pins. Update test harness to support null start positions in ERC results.

[5c407cc](https://github.com/circuitscript/circuitscript-ts/commit/5c407cc68de388dbcb60bbca5e1569f8333581e6)Add pin_set_type, pin_get_type, has_pin built-in functions and array helpers
- 
- Introduces three new built-in methods for runtime pin manipulation:
- - pin_set_type: change a component pin's electrical type at runtime
- - pin_get_type: query a component pin's current type
- - has_pin: check whether a component has a pin by numeric index or name
- 
- Also adds array_push, array_get, array_set to the registered built-in
- list, moves range/enumerate/array/pin tests into a dedicated 'builtin
- methods' describe block, and introduces NoneValue as the canonical
- null/undefined representation in ComplexType.

[e0fcc1d](https://github.com/circuitscript/circuitscript-ts/commit/e0fcc1da8092adc370ca871691b1731c9103be13)Add net class support and extend pin types
- 
- - Add double dot assignment syntax support via lastComponentReference tracking in ExecutionScope
- - Add net_class feature: nets can inherit display parameters (color, width, highlight) from a class net
- - Extend PinTypes enum with HiZ, Passive, OpenCollector, OpenEmitter, PowerInput, PowerOutput, Unspecified, NoConnect
- - Consolidate PinTypesList into AllPinTypes in PinTypes.ts and remove duplicate from globals.ts
- - Add hasParam/getParam helpers to Net class
- - Add getNetCombinedParameters to LayoutEngine for class-based parameter resolution
- - Add render test script81.cst for double dot syntax and net class assignment

[100b952](https://github.com/circuitscript/circuitscript-ts/commit/100b952b12a98800658b719899e063c17bc0149f)Update test data for explicit pin type syntax and fix single-item pin definition handling
- 
- When a pin definition has only one item, treat it as the pin type rather than
- defaulting to passive and using it as the pin name.

[007db4c](https://github.com/circuitscript/circuitscript-ts/commit/007db4c282814a51c6be16ea1d5bd68a1d23c674)Remove net_type parameter from net components and add net_class to std lib
- 
- Simplifies Net by dropping the type parameter from constructors and equality checks,
- removes net_type from net/net2/supply definitions, and adds a net_class component
- to std.cst. Restores strict SVG comparison in render tests.

[218df39](https://github.com/circuitscript/circuitscript-ts/commit/218df39f1dc7a94d9140143f2d431ce5c31c877e) fixed validation tests

[829b5c2](https://github.com/circuitscript/circuitscript-ts/commit/829b5c26d4bf70f7333873663d9eae3481b88bc0) updated params comparison

[c47c484](https://github.com/circuitscript/circuitscript-ts/commit/c47c48416cf54599ff26e27795280e5b8fb48889) updated release script

## [v0.7.4](https://github.com/circuitscript/circuitscript-ts/compare/v0.7.3...v0.7.4) - 2026-05-01

[7974f79](https://github.com/circuitscript/circuitscript-ts/commit/7974f7961556a86b0def74321fbee53ac61e30bc)Centralize version constant into src/version.ts
- 
- Replace runtime package.json parsing with a static VERSION export, removing
- the cached file-read logic in NodeScriptEnvironment and the TOOL_VERSION
- fallback in globals.ts.

## [v0.7.3](https://github.com/circuitscript/circuitscript-ts/compare/v0.7.2...v0.7.3) - 2026-05-01

[cdca91d](https://github.com/circuitscript/circuitscript-ts/commit/cdca91dd0b4d41b3f52de185b49ede67b59f792c)Add WithBracketsProperty grammar rule and improve render test pixel comparison
- 
- Separate tuple syntax in property values from grouped expressions by introducing a dedicated WithBracketsProperty alternative, regenerate the parser, and expose raw PNG images in SVG diff results for easier debugging.

[0b250f4](https://github.com/circuitscript/circuitscript-ts/commit/0b250f47479cad80cc8219cc81a6093234740c79)Support tuple syntax in parentheses and fix SVG whitespace attribute
- 
- - Extend RoundedBracketsExpr grammar rule to allow comma-separated expressions: (a, b, c)
- - Update BaseVisitor to collect all inner expressions as an array result
- - Regenerate parser from updated grammar
- - Replace deprecated xml:space="preserve" SVG attribute with CSS white-space:pre

[6191e6e](https://github.com/circuitscript/circuitscript-ts/commit/6191e6e911233b7bc844304914b91a82ba9be7f1)Add SVG title tooltips to component symbols showing source location
- 
- Each component group in the SVG output now includes a &lt;title&gt; element
- with the reference designator and source line/column for hover tooltips.
- Updates all golden SVG test fixtures to include the new title elements.

[1765e70](https://github.com/circuitscript/circuitscript-ts/commit/1765e7067595ec12e896ac648ee7a9934c2ab258) updated tooltip text
-  changed symbol default fill to transparent for hitarea

[be30be3](https://github.com/circuitscript/circuitscript-ts/commit/be30be34abaa4c84f27076fc7b1399492dfd103e)Add error handling to graphic expressions block and simplify rounded brackets visitor
- 
- - Wrap visitGraphic_expressions_block in try/catch for robustness
- - Simplify visitRoundedBracketsExpr to use passResult
- - Update test fixtures to reflect SVG whitespace attribute changes

[c31cbe6](https://github.com/circuitscript/circuitscript-ts/commit/c31cbe6dc969167560a8a5c8ff65832299e95f27)Add test for multi-line bracket syntax in component properties and drawing commands
- 
- Updates golden SVG for script59 to reflect "Component X:" tooltip prefix, and adds script80 test case verifying brackets spanning multiple lines in arrange/graphic blocks.

## [v0.7.2](https://github.com/circuitscript/circuitscript-ts/compare/v0.7.1...v0.7.2) - 2026-04-28

[e90c5fa](https://github.com/circuitscript/circuitscript-ts/commit/e90c5faf8e6008c075daa6cafbbb71970a7f9845)Remove debug console.log and fix visitScript signatures to be synchronous

## [v0.7.1](https://github.com/circuitscript/circuitscript-ts/compare/v0.7.0...v0.7.1) - 2026-04-27

[ceeb2f8](https://github.com/circuitscript/circuitscript-ts/commit/ceeb2f80dcaa54092691a23dc2f8bb725544b061)Simplify single-instance indexed refdes and warn on missing footprints
- 
-  Annotator now simplifies indexed refdes with only one instance (e.g. R1_1 → R1); controllable via --no-simplify-refdes CLI flag or simplifyRefdes option
-  KiCad export warns when components are missing footprint assignments
-  Moved componentCreationIndex and trackNewComponentCreated to BaseVisitor

## [v0.7.0](https://github.com/circuitscript/circuitscript-ts/compare/v0.6.2...v0.7.0) - 2026-04-17

[fbc42bf](https://github.com/circuitscript/circuitscript-ts/commit/fbc42bfb758afd9143747de065a581e4a3770493) added conn_double_rows to std library
-  fixed vertical label alignment (TextTop -&gt; Alphabetic)
-  added Geometry.translate helper and Alphabetic enum value
-  updated test snapshots

[273c16d](https://github.com/circuitscript/circuitscript-ts/commit/273c16d3cbbfe67f2737fcb0cde04534371a059c)add KiCad schematic export (.kicad_sch) output
- 
- - add KiCadSchGenerator and KiCadSchOutputHandler for generating KiCad schematic files
- - add s_expressions.ts utility for building KiCad S-expression syntax
- - add name= attribute to labels in std.cst to identify refdes/value fields for KiCad property mapping
- - extend pipeline and export to support kicad_sch output format

[5493892](https://github.com/circuitscript/circuitscript-ts/commit/54938926c32c4255c10aa2741fc200469ab95012) fixed tests

[ad10eaa](https://github.com/circuitscript/circuitscript-ts/commit/ad10eaa3d670360b4caba1a64057c88f73297d7c)KiCad export: share lib_symbol entries by definitionName and apply transforms at placement
- 
- - Components sharing a definitionName now emit a single canonical lib_symbol
- entry; orientation (angle + flip) is applied via the instance placement
- angle and mirror tokens instead of being baked into the geometry
- - Removed generateProject() and related project file generation code
- - Fixed label transform logic: canonical lib_symbol labels use identity
- transforms; placement labels correctly compute kicadAngle with flip/rotation
- - Exclude net/power components from BOM and board
- - Mirror value selection accounts for KiCad's rotation-then-flip order

[b259d6e](https://github.com/circuitscript/circuitscript-ts/commit/b259d6eb2f23f3470247f20514ea47a993e06a44)Support multiple output paths and per-sheet KiCad schematic generation
- 
- - Add --o flag to CLI for specifying additional output paths (repeatable)
- - Change renderScript/renderScriptCustom to accept outputPaths[] instead of single outputPath
- - Refactor KiCadSchGenerator.generate() to return [{fileName, output}] per sheet frame
- - KiCadSchOutputHandler writes one .kicad_sch file per sheet, named by sheet name

[12a8ff8](https://github.com/circuitscript/circuitscript-ts/commit/12a8ff8d322d724bb493e6d60cdea763c7c558e6)KiCad export: circle support, DNP flag, paper size, path object filtering
- 
- - Add Geometry.circle() and Circle type; SymbolDrawing.addCircle() for true circles
- - DrawItem union type (PathDrawItem | CircleDrawItem) replaces plain path objects
- - Fix circle rendering in SVG via drawBody() handling CircleDrawItem
- - Fix KiCad arc/circle detection using instanceof Flatten.Circle vs Flatten.Arc
- - Fix polyline fill: only fill closed Polygon shapes, not open polylines
- - Add _isInternalPathObject flag on ClassComponent; use it to filter path objects in KiCad output
- - Resolve paper size from sheet frame parameters instead of hardcoding A4
- - Support place:false → DNP yes in KiCad symbol instances
- - Skip frames with border:0 in KiCad rectangle output
- - Require user-defined sheet for KiCad schematic output
- - Add label IDs (pin-name_*, pin-id_*, refdes) to SymbolCustom and SymbolPlaceholder
- - Fix arc sweep direction based on startAngle &lt; endAngle comparison

[b8d961a](https://github.com/circuitscript/circuitscript-ts/commit/b8d961ae5725a56649c04091c820819856c73e79)add definitionName to components and fix label alignment for flipped symbols
- 
- - Add `definitionName` field to ClassComponent: a dash-joined identifier
- (e.g. `std-res`) derived from the scoped execution context namespace,
- used by the KiCad exporter to share lib_symbol entries across instances
- - Add `extractComponentDefinitionName` in ExecutionContext to parse the
- bracketed library namespace path into the definition name
- - Wrap library namespace segments in `[ ]` in BaseVisitor to make them
- parseable
- - Fix label anchor/baseline inversion logic for flipped symbols: separate
- horizontal vs. vertical label handling so flipX/flipY correctly swap
- anchor or dominant-baseline depending on label orientation
- - Fix label bounds debug rect to mirror position correctly after flips
- - Pin `regenerate-tests` to version `0.0.0` for stable test snapshots
- - Uncomment ShowLabelBounds flag (set to false) and minor style cleanups

[3c4c023](https://github.com/circuitscript/circuitscript-ts/commit/3c4c02303f2edecbc082368d7c067e304cc755a9)improve KiCad schematic export: pin visibility, label filtering, frame rectangles
- 
-  show pin numbers/names based on symbol type and pin definitions
-  filter out internal pin-id and pin-name labels from property output
-  emit rectangle graphics for user-defined frames

[947902c](https://github.com/circuitscript/circuitscript-ts/commit/947902c6784c9ab0634c80f26accadbaad8f77bf)KiCad export: render isNetLabel components as KiCad (label ...) tokens
- 
- Add is_label property to label component definition and wire it through
- the visitor, execute, and ClassComponent so that components marked with
- is_label=true are emitted as KiCad net-label tokens instead of lib symbols.
- Rename internal buildLabels/transformedLabels helpers to buildProperties/
- transformedProperties for clarity.

[8a22136](https://github.com/circuitscript/circuitscript-ts/commit/8a221362d147dcf9fb7f2e4252229f84d2328bb9)KiCad export: prefix lib symbols with project name as library
- 
- Renamed libSymId to librarySymbolId, returning both the full
- library-qualified symbol ID (projectName:symbolPart) and the bare
- symbol part for use in sub-symbol names. Stores the project name
- as an instance field so it is available during symbol construction.
- Also merged the two-pass geometry loop into a single pass that
- applies style properties before building each geometry node.

[7a477df](https://github.com/circuitscript/circuitscript-ts/commit/7a477df930c8c547ffd4f0066328e6c515dcc666) added test

[4fe419c](https://github.com/circuitscript/circuitscript-ts/commit/4fe419c0c53a28baab08ad39d489edfadfc9bb4f)KiCad export: auto-wrap sequence in Sheet frame when none is defined
- 
- - pipeline.ts: inject a Sheet frame around the sequence for KiCad output when no user-defined Sheet frame exists
- - testCLI.ts: update expected help text to include --kicad-version option

[f065603](https://github.com/circuitscript/circuitscript-ts/commit/f0656039ac22aa18ade72319ad8211e00976e3c9)KiCad export: disambiguate lib symbol ids when same definitionName has multiple pin counts
- 
- Adds a pin-count suffix to library symbol ids only when the same
- definitionName is used with different numPins values, avoiding id
- collisions while keeping names clean in the common case.

[ac83b5f](https://github.com/circuitscript/circuitscript-ts/commit/ac83b5f070db49bf60512bcffa6eac7e1ff57ad7) removed extra cli options

[4e6f1a6](https://github.com/circuitscript/circuitscript-ts/commit/4e6f1a6a0e8a27179483b12097b2f8da5889e1bc) do not allow nested sheets

[da3a3d2](https://github.com/circuitscript/circuitscript-ts/commit/da3a3d2b4be14ad1b8f279d520c448e5ef817418) fixed tests

## [v0.6.2](https://github.com/circuitscript/circuitscript-ts/compare/v0.6.1...v0.6.2) - 2026-03-31

[7897bfe](https://github.com/circuitscript/circuitscript-ts/commit/7897bfeec96575c88bfb090b3cd25d1a39076413) fixed tests

[6dae5b7](https://github.com/circuitscript/circuitscript-ts/commit/6dae5b7f833b512a89fc38e37a03b389b53ae4a0) missed out updated std.cst

## [v0.6.1](https://github.com/circuitscript/circuitscript-ts/compare/v0.6.0...v0.6.1) - 2026-03-31

[596f8b4](https://github.com/circuitscript/circuitscript-ts/commit/596f8b4701e1ae22f994a822fde206a207563d34) add arrow graphic command for symbol drawing
-  add string pin name support in graphic commands
-  add wire direction aliases (r, l, u, d, dw, rg, lf)
-  add refdes_offsetx/y params to std components
-  update LED symbol to use arrow command
-  fix printErrorChain for empty error chains
-  fix applyComponentAngleFromWire to use PinId
-  add test cases for direction aliases (script77) and pin name selection (script78)

[b80dbc0](https://github.com/circuitscript/circuitscript-ts/commit/b80dbc0465b91e4cd4972ca2b955e95d5456eb54) updated tests
-  updated std.cst

[a2c81a2](https://github.com/circuitscript/circuitscript-ts/commit/a2c81a2ba6047b89b3a01c1b3a0985fe77b31f28)fix wire direction ignored when only flip:y is applied
- 
- Only suppress wire orientation when both x and y axes are flipped; a single-axis flip should preserve the wire direction. Add test case script76.

## [v0.6.0](https://github.com/circuitscript/circuitscript-ts/compare/v0.5.7...v0.6.0) - 2026-03-29

[b9691aa](https://github.com/circuitscript/circuitscript-ts/commit/b9691aa007b5b2d6a52601555a19ccf9deb0b288) add join block support with inline path expressions in grammar
-  refactor at_block grammar to support inline and block expressions
-  add AtBlock type to BlockTypes
-  update visitor, executor, and parser for new grammar rules
-  add test case for path block join styles (script75)

[90998ee](https://github.com/circuitscript/circuitscript-ts/commit/90998eec9bfb31bf7d56d725f85227f7970578bc) added non_newline_expression grammar rule to support single-line at block expressions
-  regenerated parser from updated grammar
-  updated visitor and BaseVisitor to handle non_newline_expression context
-  added test case for single line expressions in at block

[195252f](https://github.com/circuitscript/circuitscript-ts/commit/195252f4bf1201733466e700f000878f10ff7283)support blank frame and sheet blocks in grammar and visitor
- 
- - updated grammar to make expressions_block optional in frame_expr
- - regenerated parser to reflect grammar change
- - visitor now skips frame execution when block is absent
- - added test case for blank frame/sheet handling

[9165ed5](https://github.com/circuitscript/circuitscript-ts/commit/9165ed5d8f0a1ed4908f6b6063ec0bcc53bf4942) add bold, italic, and color styling support for frame titles
-  add bold and italic params to text() component in std.cst
-  propagate fontStyle through geometry, layout, draw_symbols, and sizing
-  add test case for title color, bold and italic font style (script74)

[89dd336](https://github.com/circuitscript/circuitscript-ts/commit/89dd336e18e073743d3d8d91fcf267dfd28e0ad0)fix null reference in nested point path block lookup
- 
- Guard against undefined stackRef when traversing block stack for point
- path resolution; also fixes visitor to use for..of instead of forEach
- for component_select_expr to support early returns. Adds test case
- script72 covering nested point path blocks with missing stack entries.

## [v0.5.7](https://github.com/circuitscript/circuitscript-ts/compare/v0.5.6...v0.5.7) - 2026-03-24

[3dfa737](https://github.com/circuitscript/circuitscript-ts/commit/3dfa737edfd85588d8f546dfaaa75883896e4eb3) fix wire direction after branch and parallel statements
-  added test case for wire direction after branch/parallel
-  re-enabled pixel-based SVG comparison in test helpers
-  added --list flag to regenerate-tests for selective regeneration
-  updated golden SVG references

## [v0.5.6](https://github.com/circuitscript/circuitscript-ts/compare/v0.5.5...v0.5.6) - 2026-03-24

[1b9c02a](https://github.com/circuitscript/circuitscript-ts/commit/1b9c02a3349eee50f942d40bad5173890b02e6f4) updated license header
-  added package to manage license header

[b7b0684](https://github.com/circuitscript/circuitscript-ts/commit/b7b068408dfd89873c6ed76a2c1a5efdd04ed43e) added readme file

## [v0.5.5](https://github.com/circuitscript/circuitscript-ts/compare/v0.5.4...v0.5.5) - 2026-03-23

[9a86af2](https://github.com/circuitscript/circuitscript-ts/commit/9a86af21b68fddbf01db09fe45803898ebc7fcac)Improve layout engine alignment, add NumericValue utilities, and pixel-level SVG diffing
- 
- - Refactor placeAndSizeFrame with alignment param support (HAlign/VAlign), depth limiting, and improved logging
- - Add floor(), ceil(), roundDp(), copy() methods to NumericValue; roundValue() now accepts raw numbers
- - Fix floating-point precision in render.ts by rounding frame dimensions and grid calculations
- - Add pixel-level SVG comparison utilities in test helpers using resvg/pngjs/pixelmatch
- - Fix regenerate-tests sort to handle annotated file names correctly
- - Dump raw layout log on error when dumpData is enabled
- - Update golden SVG references for layout changes
- 
- Improve SplitIntoLines to handle overlap areas and track 2D positions
- 
- The layout algorithm now tracks accumX/accumY instead of a single
- accumValue, enabling proper row/column wrapping when frames would
- overlap with avoid-areas. Container frames no longer double-count
- padding. Introduces a LayoutItem type to hold per-frame position
- and size during grouping.
- 
- Updates script29 reference SVG to match new layout output.

[255f9ae](https://github.com/circuitscript/circuitscript-ts/commit/255f9ae1049574ff30d019ad9ffc6eaddcc96d6c)Add layout alignment tests and refactor layout engine
- 
- Add test scripts 65-67 covering frame title alignment (left/middle/right),
- row-direction frame layout, and mixed nested frame arrangements. Refactor
- layout.ts to improve frame sizing, title alignment, and component positioning.

[680c9d8](https://github.com/circuitscript/circuitscript-ts/commit/680c9d88d3c917cc92ab8f1741427f951b6456d1)Extract error classes into dedicated errors.ts module
- 
- Move BaseError, RuntimeExecutionError, ParseSyntaxError, ParseError,
- RenderError and related helpers from utils.ts to a new errors.ts file.
- Add AutoWireFailedError with wire reference and source context tracking
- so layout failures report the originating line in user scripts.

[3e7b245](https://github.com/circuitscript/circuitscript-ts/commit/3e7b2459eb360ac66a7efc18218ddf5e8e4fbe02) renamed alignment parameter from Middle to Center
-  updated tests accordingly

[865fbe5](https://github.com/circuitscript/circuitscript-ts/commit/865fbe5fab74fd1fd7f77d5f0c0b9b223da92b6c)Fix path block level cleanup and improve error chaining
- 
-  Fix block stack cleanup in exitBlocks to also remove inner scope levels, preventing incorrect rendering when nested path blocks are not properly closed
-  Refactor AutoWireFailedError to carry ParserRuleContext info by splitting into AutoWireFailedError_ (layout layer) and AutoWireFailedError (with context, wrapping via cause)
-  Add collectErrorChain and printErrorChain utilities for structured error output
-  Add test case script64.cst for nested path block scenarios

[f42ed3d](https://github.com/circuitscript/circuitscript-ts/commit/f42ed3db414f9c46ae50f0c6c01d40301d16cc96) added tests

[c7dcdb6](https://github.com/circuitscript/circuitscript-ts/commit/c7dcdb688cc799532daa287951eaa342d3cdd501) changed builtin methods to use snake case
-  updated tests

## [v0.5.4](https://github.com/circuitscript/circuitscript-ts/compare/v0.5.3...v0.5.4) - 2026-03-19

[532f8fa](https://github.com/circuitscript/circuitscript-ts/commit/532f8fa8fa8ca7b5f6144cd04f8adb91bc88f4b2)Introduce global styles system and standardize param names to snake_case
- 
-  Added Styles class to centralize line, text, wire, and fill style configuration
-  Renamed camelCase graphic/frame params to snake_case (lineWidth → line_width, lineColor → line_color, etc.)
-  Added background_color support for document/frame rendering
-  Propagate styles through pipeline into graph layout and SVG render stages
-  Added KeywordRefdesPrefix constant and Defaults for wire/line widths
-  Updated std.cst and all test golden files to reflect new param names

## [v0.5.3](https://github.com/circuitscript/circuitscript-ts/compare/v0.5.2...v0.5.3) - 2026-03-17

[b849679](https://github.com/circuitscript/circuitscript-ts/commit/b84967934678a64cb07cd8f74f4a5447bd926e19) remove unused code
-  fixed handling of trailers in validation visitors

## [v0.5.2](https://github.com/circuitscript/circuitscript-ts/compare/v0.5.1...v0.5.2) - 2026-03-17

[a6ffead](https://github.com/circuitscript/circuitscript-ts/commit/a6ffeaddd249cf257f802ca4f8f6a9e2a6fde25e)Support trailer access in double-dot property set expressions
- 
- Extends the double_dot_property_set_expr grammar rule to support trailers,
- enabling nested property assignment (e.g. `..component.pin.param = value`).
- Refactors property setting logic from execute.ts into the visitor layer using
- the reference resolution system, and extracts resolveTrailersForReference as
- a reusable method in BaseVisitor.

[22e2a97](https://github.com/circuitscript/circuitscript-ts/commit/22e2a97fb896760a8ecc23378ce50a7c0c779b0b)Change net property access syntax to use .net. accessor
- 
- Net properties like color, lineWidth, highlight are now accessed via
- component.net.color instead of component.color. Refactored assignment
- logic into shared assignValueToReference method, unified trailer
- resolution to a loop-based approach, and updated setInstanceParam to
- handle nested multi-level trailer paths.

[1dfd3a4](https://github.com/circuitscript/circuitscript-ts/commit/1dfd3a4b628a9181fdd2e2c6a77a57ca82606c30)Add document-level grid style and color properties
- 
- - Add GridStyle and GridColor to FrameParamKeys
- - Add DocumentVariable type that exposes document properties to the render pipeline
- - Pass DocumentVariable through renderSheetsToSVG so grid appearance can be controlled via document.grid_style and document.grid_color
- - Add tests for grid_style="none" and custom grid_color

[82f2d52](https://github.com/circuitscript/circuitscript-ts/commit/82f2d52e2e296f22aa710aeac6726941d62fb5ae) added test for label properties

## [v0.5.1](https://github.com/circuitscript/circuitscript-ts/compare/v0.5.0...v0.5.1) - 2026-03-12

[6dd3774](https://github.com/circuitscript/circuitscript-ts/commit/6dd3774038687205c6ad0be30d26333089447225) removed unused fonts

## [v0.5.0](https://github.com/circuitscript/circuitscript-ts/compare/v0.4.1...v0.5.0) - 2026-02-21

[357794e](https://github.com/circuitscript/circuitscript-ts/commit/357794e81d237285c26610b4ce88492b6d3f1d9b)Add semantic tokens support and improve error handling
- 
- - Add comprehensive semantic tokens visitor with tests
- - Improve function/variable detection in semantic analysis
- - Add better error messages for undefined functions and components
- - Fix test descriptions and cache test imports
- - Update ESLint config to use correct tsconfig reference
- - Enhance wire expression validation
- - Fix error position reporting to use 1-based column indexing
- 
- Co-Authored-By: Claude Sonnet 4.5 &lt;noreply@anthropic.com&gt;

[bb9ccd5](https://github.com/circuitscript/circuitscript-ts/commit/bb9ccd5c7c2505611795ce1930c1adcc7082cc6a)Refactor numeric value types into separate modules
- 
- Extracted NumericValue, PercentageValue, WrappedNumber, and BlockTypes classes from their original locations into dedicated files for better code organization and maintainability.
- 
- Key changes:
- - Moved NumericValue, NumberOperator, and related functions from ParamDefinition.ts to new NumericValue.ts
- - Extracted PercentageValue to PercentageValue.ts
- - Extracted WrappedNumber to WrappedNumber.ts
- - Moved BlockTypes enum from globals.ts to BlockTypes.ts
- - Updated all imports across the codebase to reference new file locations
- - Improved lexer diagnostics initialization to only create collector when enabled
- - Fixed tsconfig structure to properly define rootDir and includes for each build target

## [v0.4.1](https://github.com/circuitscript/circuitscript-ts/compare/v0.4.0...v0.4.1) - 2026-02-20

[ca7ecce](https://github.com/circuitscript/circuitscript-ts/commit/ca7ecce7221e3665ac702ee185c821cf1e93a390) minor fix
-  fixed exports

## [v0.4.0](https://github.com/circuitscript/circuitscript-ts/compare/v0.3.2...v0.4.0) - 2026-02-20

[5f67814](https://github.com/circuitscript/circuitscript-ts/commit/5f678149024091dc5b469c92a1d54d1fdcebbcc3)Split ANTLR grammar into separate lexer and parser files
- 
- Refactored the monolithic CircuitScript.g4 grammar file into separate
- CircuitScriptLexer.g4 and CircuitScriptParser.g4 files for improved
- modularity and performance. Added comprehensive lexer diagnostics system
- with token-level tracing and performance analysis capabilities.
- 
- Key changes:
- - Split CircuitScript.g4 into CircuitScriptLexer.g4 and CircuitScriptParser.g4
- - Added LexerDiagnosticListener.ts for detailed lexer performance analysis
- - Renamed CircuitScriptVisitor.ts to CircuitScriptParserVisitor.ts
- - Updated all imports and references throughout codebase
- - Added CLI flags for lexer diagnostics (--lexer-diagnostics, --lexer-verbose, etc.)
- - Updated package dependencies for ANTLR4 tooling
- - Regenerated parser and lexer TypeScript files from new grammar split
- 
- This change improves grammar maintainability and adds powerful debugging
- capabilities for language development.
- 
- Co-Authored-By: Claude Sonnet 4.5 &lt;noreply@anthropic.com&gt;

[2396652](https://github.com/circuitscript/circuitscript-ts/commit/2396652b4129b23b5f3b01961dcca4db7ae68f71)Refactor parser grammar and simplify visitor pattern
- 
- Simplified expression handling in the ANTLR grammar by consolidating
- value_expr and atom_expr rules, removing redundant intermediate nodes.
- Updated visitor methods to use new passResult helper for cleaner
- result propagation. Regenerated parser files with optimized grammar.

[503d6ac](https://github.com/circuitscript/circuitscript-ts/commit/503d6ac544d172d0bd05308a407d943c55e1a08f)Refactor grammar rules for clarity and consistency
- 
- - Move assignment_expr before add_component_expr for better rule ordering
- - Replace pin_select_expr2 with property_key_expr in at_block_pin_expr
- - Extract properties_block as a reusable rule for component/module/graphic blocks
- - Simplify parameters rule to reduce ambiguity
- - Simplify function_args_expr rule structure
- - Remove extra STRING_VALUE from property_expr
- - Reorder at_block_header before at_block for forward reference clarity
- - Reorder to_component_expr after at_block in graph_expressions alternatives
- - Regenerate parser and update visitor accordingly

[7592080](https://github.com/circuitscript/circuitscript-ts/commit/7592080bc7c486fbd9df076050d0dbdc7a669f40)Unify atom_expr and function_call_expr into callable_expr with trailer rule
- 
- Replace separate atom_expr/function_call_expr/trailer_expr/trailer_expr2
- grammar rules with a single callable_expr + trailer rule. Implement
- visitCallableExpr and visitTrailer in BaseVisitor to handle dot access,
- array index, and function call trailers in a unified traversal. Update
- assignment_expr and operator_assignment_expr to use callable_expr on LHS.

[c458333](https://github.com/circuitscript/circuitscript-ts/commit/c458333bdf8efec9f536a7bd85102ba020149802)Optimize lexer token ordering and inline binary operators in grammar
- 
- - Reorder WS rule after NEWLINE to fix token precedence
- - Extract DecimalIntegerLiteral and DecimalLiteral as fragments
- - Make NUMERIC_VALUE require a unit suffix (remove optional modifier)
- - Inline binary_operator rule into BinaryOperatorExpr for flatter AST
- - Remove property_set_expr rule (superseded by assignment_expr)
- - Reorder expression alternatives to improve parse performance
- - Update visitor to use inlined operator tokens directly from context

[49bd73b](https://github.com/circuitscript/circuitscript-ts/commit/49bd73b851f49524b81b47d66827e336b755c826)Refactor import grammar rules and improve token definitions
- 
- Consolidate import_all_simple and import_specific grammar rules into a single import_specific_or_all rule using a choice operator for cleaner syntax. Add proper escape sequence support to STRING_VALUE tokens and simplify INTEGER_VALUE definition using DecimalIntegerLiteral fragment. Remove unused ALPHA_NUMERIC token.

[073850b](https://github.com/circuitscript/circuitscript-ts/commit/073850b4e373d4a78469514ae5e18a4051d6917f)Merge operator_assignment_expr into assignment_expr
- 
- Consolidate simple (=) and compound (+=, -=, *=, /=, %=) assignments
- into a single grammar rule and visitor method, removing the separate
- operator_assignment_expr rule and its associated visitor methods.

[74681b7](https://github.com/circuitscript/circuitscript-ts/commit/74681b7e40a0f90429a66cd8fec1cf74fb624f97)Improve grammar organization and simplify visitor pattern
- 
- Reorganized ANTLR grammar rules for better clarity and consistency:
- - Aligned token definitions in lexer for improved readability
- - Restructured graph_expressions to flatten rule hierarchy
- - Simplified part_match_block handling to filter undefined results
- - Refactored visitor methods to use visitChildren() where appropriate
- 
- These changes improve code maintainability without altering language semantics.

[eabfdc7](https://github.com/circuitscript/circuitscript-ts/commit/eabfdc71f5d82086581f71e336b732f69fedb545)Remove property_set_expr2 and simplify component_modifier_expr
- 
- Remove the redundant property_set_expr2 and assignment_expr2 grammar rules,
- and broaden component_modifier_expr to accept data_expr instead of the
- narrower (value_expr | ID). Update generated parser and visitor accordingly.

[12b41bf](https://github.com/circuitscript/circuitscript-ts/commit/12b41bf9ac4925b0c2b581fe8cc35df6e36f521f)Inline wire_atom_expr into wire_expr and reorder grammar rules
- 
- Simplify the grammar by removing the wire_atom_expr intermediate rule
- and handling wire segments directly in wire_expr. Also reorder function-
- related rules for better logical grouping and simplify function_args_expr
- and function_def_expr.

[3b0c927](https://github.com/circuitscript/circuitscript-ts/commit/3b0c927b19ded014f55e44d4ca419a7b60b7a694)Remove redundant grammar rules and consolidate annotation handling
- 
- - Remove at_block_pin_expression_simple/complex sub-rules, inlining them directly into at_block_pin_expr
- - Remove import_annotation_expr rule, reusing annotation_comment_expr for import annotations
- - Update annotation_comment_expr to support optional IDs and minus tokens (matching previous import_annotation_expr behavior)
- - Update BaseVisitor and visitor to use the renamed/consolidated rule methods
- - Re-number parser rule constants to reflect removed rules

[eddeb5a](https://github.com/circuitscript/circuitscript-ts/commit/eddeb5a8ccf36a8e294afabe0b72b64dd3d81543)Reorganize source into render/ and semantic-tokens/ subdirectories
- 
- Move draw_symbols, export, geometry, graph, layout, and render into
- src/render/, and SemanticTokenVisitor into src/semantic-tokens/.
- Extract pipeline logic from helpers into src/pipeline.ts, and add
- KiCadNetListOutputHandler, PaperSizes, getSemanticTokens, and
- validateScript modules.

[a43ee13](https://github.com/circuitscript/circuitscript-ts/commit/a43ee13beebd2f61e96f4f80ff0f89c03e7c97bf)Merge part_condition_key_only_expr into part_value_expr
- 
- Consolidates the two similar grammar rules by extending part_value_expr
- to accept either a match block or data expressions, removing the need
- for the separate part_condition_key_only_expr rule.

[84b5cf9](https://github.com/circuitscript/circuitscript-ts/commit/84b5cf9ccb2eec614630b59ab8837790e05d3805)Fix pin label rendering for vertical pins and improve robustness
- 
-  Fix pin name/id label positioning for 90° and 270° angle pins
-  Add display_id=false to std.cst pins (res, cap, ind) to suppress pin IDs
-  Relax string escape handling in lexer to support arbitrary escape sequences
-  Support .cst file extension in import paths (optional now)
-  Fix getDirPath to return directory itself when path is a directory
-  Skip empty string import paths in resolveAllImportFilepaths
-  Add parseError flag and importStatement to ImportedLibrary
-  Store imports as SerializedExpression in LibraryCacheIR (schema v3)
-  Clear errors array before parsing imported files in renderScriptCustom
-  Update golden SVG test fixtures for all affected test scripts

[812b5c8](https://github.com/circuitscript/circuitscript-ts/commit/812b5c8864f86f9d4653d9294088983bc5cfc852)Simplify point_expr to always use data_expr
- 
- Remove the ID-only alternative from point_expr grammar rule, requiring
- all point references to use data_expr. Update the visitor to use
- keepReference when resolving point values, falling back to result.name
- for identifier-based lookups.

[7cbbd29](https://github.com/circuitscript/circuitscript-ts/commit/7cbbd29f2fdb47e07cecd8614898201c4fa63242)Pre-load all imports synchronously before visitor execution
- 
- Introduce an import resolver that eagerly resolves and reads all
- transitive import file paths before the visitor runs, storing them in
- a `loadedFiles` map. The visitor then reads from this in-memory store
- instead of performing async file I/O during tree traversal, allowing
- the visitor pipeline (visitScript, importCommon, handleImportFile,
- parseFileWithVisitor) to become fully synchronous. Also adds opt-in
- cache support for imported library scopes via content hash.

[11ee2d8](https://github.com/circuitscript/circuitscript-ts/commit/11ee2d8eaeb8bd5420734d8feabc0358535aba25)Extract DefaultPostAnnotationCallback and fix cache token tracking
- 
- - Move DefaultPostAnnotationCallback out of helpers.ts into its own file
- - Track parsed tokens/tree pairs in ImportedLibrary.referencedTokens for cached library annotation support
- - Store tokens/tree on CFunctionEntry after lazy loading
- - Fix serializer to strip trailing NEWLINE/DEDENT tokens from function definitions
- - Fix top-level expression grouping to join with empty string and preserve newlines within groups
- - Merge imported library scope into main executor after processing
- - Export AnnotatedFile, ExternalLibAnnotationFile, RefdesOutputType types from helpers.ts

[7022ba3](https://github.com/circuitscript/circuitscript-ts/commit/7022ba3a4644d47957b1260f3d8ea28f97e60261)Extract annotation utilities and apply refdes to cache serialization
- 
- Move RefdesModification type and generateModifiedSourceText into a shared
- utils module under src/annotate/. Apply refdes annotations when serializing
- library scope to cache so cached output reflects annotation comments.
- Rename addModifications to addRefdesModifications for clarity.

[806af3c](https://github.com/circuitscript/circuitscript-ts/commit/806af3ca1011dea83991b001fc717e33c098cbf8)Add cache test suite and simplify cache storage paths
- 
- - Add comprehensive tests for cache hash, storage, and import integration
- - Add lib1.cst test fixture for cache integration tests
- - Simplify getCachePath to use a single file per library (no hash in filename)
- - Improve duplicate function warning to include function name

[39ede42](https://github.com/circuitscript/circuitscript-ts/commit/39ede42ccc4a12c8e3f9d4c8741f880aec8644b1) Changed import syntax from ID to string
-  updated tests

[42777ba](https://github.com/circuitscript/circuitscript-ts/commit/42777bac80515ebe64c940e8adad256a139ab741)Refactor validator to pre-load imports and use sync visiting
- 
- Pre-load all imported files before visiting so the symbol validator
- can use synchronous visit() instead of visitAsync(). Updates
- SymbolValidatorVisitor to handle the new CallableExpr and
- create_graphic_expr grammar rules, disables import caching in
- validator visitors, and adds filePath parameter to getSemanticTokens.

[9e11ded](https://github.com/circuitscript/circuitscript-ts/commit/9e11ded3f8b30976779aa98989065d5fc2a3b1e2)Implement lazy loading for cached library functions
- 
- - Add lazy function loading via CFunctionEntry.lazyLoader callback, so cached
- library functions are only parsed and executed on first call rather than
- eagerly on import
- - Consolidate import resolution and file loading into BaseVisitor.resolveImportsAndLoad
- method, removing duplicated logic from helpers.ts and test helpers
- - Thread fileLineOffset through onImportFile callback and parseFileWithVisitor
- to correctly position cached function source text within the original file
- - Add lineOffset support to MainLexer so re-parsed function snippets report
- accurate line numbers for refdes annotations
- - Store function start position in SerializedFunctionDef cache type and use it
- during deserialization to apply the correct line offset
- - Split enableCachedImports into separate read/write flags for finer control
- - Return CFunctionEntry from createFunction and add createFunctionLazyLoaded helper

[df7ca45](https://github.com/circuitscript/circuitscript-ts/commit/df7ca4566b4f65023ea0bf1f5836fd06dabcf112)Add RefdesAnnotationVisitor tests and fix error propagation in helpers
- 
- - Add testAnnotate.ts with tests for RefdesAnnotationVisitor output format
- - Extend testCache.ts with annotation cache consistency tests and expose tree/tokens from runImportScript
- - Fix renderScriptCustom to collect throwError into errors array instead of immediately throwing, preventing valid render when errors exist
- 
- Co-Authored-By: Weihao &lt;weihao@example.com&gt;

[300316a](https://github.com/circuitscript/circuitscript-ts/commit/300316a23cdf56792af0bbf768787be9da058bcc)Add library scope caching infrastructure
- 
- Introduces serialization, deserialization, hashing, and disk storage
- modules for caching parsed library scopes to speed up repeated imports.

[6529996](https://github.com/circuitscript/circuitscript-ts/commit/65299962624deb9cbcaf8978636179a961499268)Add transitive import cache tests and fix pin label rotation for rotated components
- 
- - Added cache integration tests for transitive imports (lib2 → lib3) covering
- cache creation, hit, invalidation, corruption fallback, and round-trip serialization
- - Added lib2.cst and lib3.cst test fixtures for chained import scenarios
- - Fixed pin label rotation in draw_symbols.ts: use combined component+label angle
- to determine when text is upside-down, preventing incorrect flip behavior
- - Updated golden SVG references for script5 and script27

[175c4fa](https://github.com/circuitscript/circuitscript-ts/commit/175c4fa5e26efdd9e34bbdf1725a2a552cba7f38)Optimize lexer memory usage and diagnostic collection
- 
- - Replace token queue shift() with head-pointer dequeue for O(1) removal, compacting periodically
- - Replace queueSizeSamples array with running sum/count to avoid storing every sample
- - Add recordTokenStream flag to skip token stream recording when not needed
- - Cache token type name lookups in a Map to avoid repeated vocabulary lookups
- - Optimize onNewLine() string splitting to avoid regex allocations
- - Switch SimpleStopwatch from Date to performance.now() for higher resolution timing
- - Add enableLexerTokenStream option to parseFileWithVisitor
- - Add visitTrailer stub to RefdesAnnotationVisitor
- - Improve EOF filter in nextToken to use in-place compaction instead of filter()
- - Add error detection check in testCLI annotation test

[344bc79](https://github.com/circuitscript/circuitscript-ts/commit/344bc798a2947b333454989154a6e40f7d5d9a68)Minor cleanups

[12ba3ac](https://github.com/circuitscript/circuitscript-ts/commit/12ba3ac574956f27aae07a74b879656c0a748660) fixed import
-  updated gitlab test command
-  moved environment
-  added ESM specific environment
-  use ESM specific environment for tests

[24f7e1b](https://github.com/circuitscript/circuitscript-ts/commit/24f7e1b2092112687d6a160d8e22128f012f6af6)Refactor cache to serialize top-level expressions instead of variables
- 
- Replace variable snapshot serialization with grouped top-level expression
- blocks. Expressions are re-executed on cache load to restore side effects,
- using their original source positions for correct refdes annotation.
- 
- Bump CACHE_SCHEMA_VERSION to 2.

[1c46f67](https://github.com/circuitscript/circuitscript-ts/commit/1c46f678083339006e5dc4ace6be7ef52677f9cc)Refactor import context creation and defer cache writes
- 
- Move import context creation before the cache-hit check so both
- cache and non-cache paths share the same context setup. Replace
- inline cache writes with a deferred writeToCache flag on ImportedLibrary,
- flushed via cacheLibraries() after annotation. Add fileHash field to
- ImportedLibrary and expose getModifications() on RefdesAnnotationVisitor.

[e08128c](https://github.com/circuitscript/circuitscript-ts/commit/e08128c469ae230c04739ee4feaad8af40d9ae29)Rename pin display parameter and add pin name visibility control
- 
- - Rename 'display_pin_id' to 'display_id' for clarity
- - Add 'display_name' parameter to control pin name visibility
- - Remove default angle properties from net, cap, and ground components
- - Move PinTypesList constant to globals.ts for better organization
- - Improve pin type and name parameter parsing logic in draw_symbols.ts

[158d1c4](https://github.com/circuitscript/circuitscript-ts/commit/158d1c46a32532e86b189f5a502caae6090b751d)Re-organize annotation related files

[98e7bc7](https://github.com/circuitscript/circuitscript-ts/commit/98e7bc77d07f886cfff5c62139b7f1d9c9d80759)Support custom refdes prefix via refdesPrefix parameter
- 
- Allow components to specify a custom reference designator prefix
- using the refdesPrefix parameter, bypassing the default type-based
- prefix lookup in ComponentRefDesPrefixes.

[80f8745](https://github.com/circuitscript/circuitscript-ts/commit/80f874541c6de96c034460ba76424ecbdab65182) fixed test
-  revert back gitlab-ci

[f3c6a1e](https://github.com/circuitscript/circuitscript-ts/commit/f3c6a1e752a800db610da1f18c8ec3e032df230d)Speed up parsing using SLL prediction mode

[1ec4896](https://github.com/circuitscript/circuitscript-ts/commit/1ec4896c756d9f32f281b0bd0bb3d62df8e38a77)Fixed bug in pin rotation

[6790a64](https://github.com/circuitscript/circuitscript-ts/commit/6790a64a5a992f0955a60c0720789835621b7f23) fixed directory resolution for cjs

## [v0.3.2](https://github.com/circuitscript/circuitscript-ts/compare/v0.3.1...v0.3.2) - 2026-01-22

[6cd3944](https://github.com/circuitscript/circuitscript-ts/commit/6cd3944fec56c7485df7d4d2d31e6f75bfed88db)Consolidate external refdes annotations into single JSON file
- 
- Changes the external refdes annotation system to use a single JSON file per main schematic file instead of individual files per library. The refdes file is now named after the main schematic (main.refdes.json) and contains a structured format with library entries that store component reference designators by library name and path.
- 
- Updates:
- - RefdesAnnotationVisitor: Return dictionary mapping refdes to position strings
- - helpers.ts: Collect all external refdes libraries and write to single consolidated JSON
- - visitor.ts: Update checkLibraryHasRefdesFile to read from centralized format
- - Tests: Update expected test data files to reflect new naming and structure

## [v0.3.1](https://github.com/circuitscript/circuitscript-ts/compare/v0.3.0...v0.3.1) - 2026-01-10

[39c8e0e](https://github.com/circuitscript/circuitscript-ts/commit/39c8e0e5c13edf75c96254fc45b4508f26f7e7fe)Missed out BOM group_by property

## [v0.3.0](https://github.com/circuitscript/circuitscript-ts/compare/v0.2.0...v0.3.0) - 2026-01-10

[245e216](https://github.com/circuitscript/circuitscript-ts/commit/245e21652e9e92165a375ccdc3edaae5cb6174a6)Rename module terminology to library throughout codebase
- 
- Refactor all references from "module" to "library" to better reflect the purpose of imported CircuitScript files. This includes renaming the ImportedModule class to ImportedLibrary, updating grammar definitions, execution contexts, and all related variables and comments.
- 
- Changes include:
- - Rename ImportedModule class to ImportedLibrary with updated properties (moduleName -&gt; libraryName, moduleNamespace -&gt; libraryNamespace, moduleFilePath -&gt; libraryFilePath)
- - Update ANTLR grammar to use libraryName instead of moduleName
- - Refactor ExecutionScope to use libraries map instead of modules
- - Update reference type from ReferenceTypes.module to ReferenceTypes.library
- - Regenerate parser with updated grammar
- - Update test data JSON files to reflect library terminology
- - Update all inline comments and log messages

[27f4ca8](https://github.com/circuitscript/circuitscript-ts/commit/27f4ca8c688e35e63473552c90b0db2e8bf3f880)Consolidate TypeProps enum into ComponentTypes
- 
- Remove duplicate TypeProps enum and migrate all references to use the existing ComponentTypes enum instead. This eliminates redundant type definitions and improves code consistency across the component type system.
- 
- Changes:
- - Remove TypeProps enum from src/objects/types.ts
- - Update all TypeProps references to ComponentTypes
- - Add resistor type to ComponentTypes enum
- - Remove unused imports

## [v0.2.0](https://github.com/circuitscript/circuitscript-ts/compare/v0.1.33...v0.2.0) - 2026-01-10

[591ed14](https://github.com/circuitscript/circuitscript-ts/commit/591ed14869ccdbbae05a3c018426acc6e9a5f3fd)Refactor file system operations to use environment abstraction
- 
- Moves file system operations from direct fs module usage to the
- NodeScriptEnvironment class for better encapsulation and testability.
- 
- - Add fs wrapper methods to NodeScriptEnvironment (existsSync, mkdirSync, createWriteStream)
- - Update BomGeneration to accept environment parameter for file operations
- - Replace direct fs calls with environment methods throughout codebase
- - Add 'from' keyword to semantic token visitor for import statement support
- - Fix flipX/flipY boolean to numeric conversion in execute.ts

## [v0.1.33](https://github.com/circuitscript/circuitscript-ts/compare/v0.1.32...v0.1.33) - 2026-01-10

[c291596](https://github.com/circuitscript/circuitscript-ts/commit/c2915965313226cc36f206d8f37121c52b23dc2e)Removed -c option from command line tool

## [v0.1.32](https://github.com/circuitscript/circuitscript-ts/compare/v0.1.31...v0.1.32) - 2026-01-10

[bf3fae8](https://github.com/circuitscript/circuitscript-ts/commit/bf3fae8ef8a43477ff56dbd87460e9de05a63d8e)Add import annotation support and file path tracking
- 
- This commit introduces several enhancements to the import system:
- - Adds import annotation syntax (#=annotate) to enable refdes annotation for imported modules
- - Implements file path tracking through visitor stack to maintain context during parsing
- - Updates grammar to support import_annotation_expr for all import variants
- - Enhances ClassComponent references with file path metadata
- - Modifies ImportedModule to store parse tree and token stream
- - Improves RefdesAnnotationVisitor to handle import contexts properly
- 
- The changes enable better control over reference designation behavior in imported modules and improve debugging capabilities through enhanced context tracking.

[66116e9](https://github.com/circuitscript/circuitscript-ts/commit/66116e9a9edac71d4821d222d0d8327b81a4c59b)Add property metadata support to CircuitScript grammar
- 
- This commit extends the property expression syntax to support optional metadata strings
- before the colon separator, enabling richer property annotations. This change updates
- both the grammar definition and regenerates the TypeScript parser to support capturing
- metadata tokens that can be used for property validation, documentation, or other
- contextual information.

[1d18fc6](https://github.com/circuitscript/circuitscript-ts/commit/1d18fc6a4857b940bc049c0d6695734d6afc5a89)Add multi-unit component architecture
- 
- Introduce ComponentUnit class to support components with multiple units (e.g., multi-gate ICs). Each unit maintains its own pin definitions, display properties, and layout information while sharing common component data.
- 
- Key changes:
- - Add ComponentUnit class with unit-specific properties (pins, display, arrange)
- - Update component instance naming to include unit identifier using comma delimiter
- - Modify layout and graph systems to work with component units
- - Add getUnit() method to resolve units from components
- - Update rules checking to use unit instance names

[e494063](https://github.com/circuitscript/circuitscript-ts/commit/e494063cb5a87631e13bb777dd0c2774fc2a8041)Add multi-file project support and expand test coverage
- 
- Implements file context tracking in visitor to support multi-file CircuitScript projects.
- Adds comprehensive test suite for multi-file scenarios and text rendering capabilities.
- 
- - Add file entry/exit methods to visitor for proper file context management
- - Refactor test helpers to support file path tracking in runScript
- - Add script59 test cases for multi-file project validation
- - Add script56-58 test cases for text rendering features
- - Include expected SVG outputs and refdes JSON files for validation
- - Extract readFile helper function for consistent file loading

[bf7dd4b](https://github.com/circuitscript/circuitscript-ts/commit/bf7dd4b4e55560f5c80654422d1177832ac99416)Add external refdes annotation system with JSON file support
- 
- Introduces a new refdes annotation output format that stores reference
- designators in separate JSON files alongside source files. This enables
- tracking component references without modifying source code directly.
- 
- Key changes:
- - Add annotate-external import annotation for JSON-based refdes output
- - Implement file path tracking during module execution
- - Add RefdesModification type to separate annotation data from rendering
- - Support loading refdes annotations from external JSON files
- - Add environment helpers for path manipulation (dirname, basename, join)
- - Fix async file exists check in environment

[add08d7](https://github.com/circuitscript/circuitscript-ts/commit/add08d79d77f41bbdd93e1a1ca24a07b041cf565)Enhance multi-unit component support with pin-to-unit mapping
- 
- This commit improves the multi-unit component architecture by introducing a pin-to-unit
- mapping system that correctly associates pins with their respective component units.
- Key changes include:
- 
- - Add pinUnitMap to ClassComponent for efficient pin-to-unit lookups
- - Implement getUnitForPin() method to replace generic getUnit() calls
- - Add unit suffix support for multi-unit component reference designators
- - Update layout and graph logic to use pin-specific unit resolution
- - Refactor unit definition extraction to track numeric pin IDs across units
- - Add refdesSuffix property to ComponentUnit for proper multi-unit labeling
- 
- This ensures that operations on component pins correctly target the appropriate unit,
- which is critical for multi-unit components like dual op-amps or quad gates.

[df56ce9](https://github.com/circuitscript/circuitscript-ts/commit/df56ce9787e16d60f6a60ff49ef19805669fcd28)Add pin arrangement support for custom components
- 
- Implement ability to specify pin positioning for custom components using
- arrange directive with top/right/bottom/left sides. Update symbol drawing,
- layout engine, and execution logic to support custom pin arrangements.

[abc5c1d](https://github.com/circuitscript/circuitscript-ts/commit/abc5c1d9d37e761f1a2ab9b1492ab7952d1be915)Improve ERC error messages with component reference designators
- 
- This commit enhances the Electrical Rules Check (ERC) reporting by including
- component reference designators and pin numbers in error messages. This makes
- it significantly easier for users to identify and locate issues in their circuits.
- 
- Changes:
- - Update unconnected pin messages to show "Unconnected pin: &lt;refdes&gt; pin &lt;num&gt;"
- - Update no-connect violation messages to include target component information
- - Fix unit-aware pin checking in ERC rules to use correct component units
- - Add success message when no ERC issues are found
- - Update test expectations to match new error message format
- - Refactor forEach loops to for...of loops for better readability
- 
- This improves the developer experience by providing actionable error messages
- that directly reference component designators from the schematic.

## [v0.1.31](https://github.com/circuitscript/circuitscript-ts/compare/v0.1.30...v0.1.31) - 2026-01-04

[e6b83b0](https://github.com/circuitscript/circuitscript-ts/commit/e6b83b04e139ad3388ada430f1980f6c4fe54b83)Fixed build script

## [v0.1.30](https://github.com/circuitscript/circuitscript-ts/compare/v0.1.29...v0.1.30) - 2026-01-04

[2f92b18](https://github.com/circuitscript/circuitscript-ts/commit/2f92b183b244eb93638e73cf5d5572a27fbe6538)Update import syntax to enable specific and wildcard imports
- 
- Changes the CircuitScript import syntax to use Python-style wildcard imports.
- Updates grammar, parser, visitor, and all test files to support the new syntax.

[0db0f3c](https://github.com/circuitscript/circuitscript-ts/commit/0db0f3c46485f53adac61093344b1e4237eef911)Cleaned up validation tests

[c76bc61](https://github.com/circuitscript/circuitscript-ts/commit/c76bc61be4c247376bb521634723a12f4d7645a0)Add comprehensive test coverage for import functionality
- 
- This commit enhances the test infrastructure to support import path resolution and adds extensive test cases for the new import features. Changes include test helper improvements to properly track script file paths during execution, plus new test files covering various import scenarios (module imports, specific imports, wildcard imports, and combinations).

[5ca064a](https://github.com/circuitscript/circuitscript-ts/commit/5ca064ac5440bb870c2347519120b3e12ee3768e)Fixed environment logging bug

## [v0.1.29](https://github.com/circuitscript/circuitscript-ts/compare/v0.1.28...v0.1.29) - 2025-12-29

[6f30f71](https://github.com/circuitscript/circuitscript-ts/commit/6f30f71c7ea44a933cb2e2aa2b7aa1c561d3fe34)Fix import path resolution and improve environment tracking
- 
- - Change import resolution from module-relative to file-relative paths
- - Add current file tracking to environment system
- - Add environment debug logging in BaseVisitor
- - Fix semantic token parsing for operator assignments and imports
- - Add default net name generation for unnamed nets

## [v0.1.28](https://github.com/circuitscript/circuitscript-ts/compare/v0.1.27...v0.1.28) - 2025-12-28

[f898fbd](https://github.com/circuitscript/circuitscript-ts/commit/f898fbd18bc7b0961d324f3bf840221ed565a936) fixed semantic token parsing

## [v0.1.27](https://github.com/circuitscript/circuitscript-ts/compare/v0.1.26...v0.1.27) - 2025-12-28

[9835373](https://github.com/circuitscript/circuitscript-ts/commit/9835373f9b6a1dbbfa82ebdc6077749289bec400) minor type fix

## [v0.1.26](https://github.com/circuitscript/circuitscript-ts/compare/v0.1.25...v0.1.26) - 2025-12-28

[e6e90b0](https://github.com/circuitscript/circuitscript-ts/commit/e6e90b0989605da9771e89b68d9333b1870474c9) export RefdesAnnotationVisitor

## [v0.1.25](https://github.com/circuitscript/circuitscript-ts/compare/v0.1.24...v0.1.25) - 2025-12-28

[c6ce406](https://github.com/circuitscript/circuitscript-ts/commit/c6ce40620eb6997e6e3080531bf00cc8a3823aa1) extracted out default annotation handling

## [v0.1.24](https://github.com/circuitscript/circuitscript-ts/compare/v0.1.23...v0.1.24) - 2025-12-22

[f8aefae](https://github.com/circuitscript/circuitscript-ts/commit/f8aefae17ffc72703f388c49a03aa3ebf18bad75)Add component matching system with conditional parameter assignment
- 
- Introduces a new component matching framework that allows conditional parameter assignment based on component properties. This includes:
- - New ComponentMatchConditions module with condition tree structures
- - Grammar support for 'set' expressions with nested condition blocks
- - Visitor implementation to process part_set_expr and build condition trees
- - ExecutionScope enhancements to handle component matching logic
- - ParamDefinition extensions to support NumericValue comparisons
- 
- This feature enables declarative parameter assignment based on component type and existing parameter values, providing more flexible component configuration.

[a951fb8](https://github.com/circuitscript/circuitscript-ts/commit/a951fb8f8e14a35720101e4cc090e6dff07bb624)Reorganize test structure and add BOM generation tests
- 
- Restructure test data files:
- - Move all test data files into __tests__/testData/ directory hierarchy
- - Organize by test type (parseData, renderData, cliTest, rulesCheckData, bomData)
- - Update all test file paths to reference new structure
- 
- Add BOM generation test suite:
- - Create testBOM.ts with configurable column and grouping tests
- - Add test scripts (script1.cst, script2.cst) with expected JSON outputs
- - Extend helpers.ts with BOM generation support and JSON comparison utilities
- 
- Update test infrastructure:
- - Add expectJsonOutput() helper for JSON test validation
- - Extend renderCommon() with optional BOM generation
- - Update package dependencies for BOM functionality

[c8bccac](https://github.com/circuitscript/circuitscript-ts/commit/c8bccacdeba922fa892ba8bc7c12f73d5d41fbb8)Fixed handling for integer value

[cd8dbe3](https://github.com/circuitscript/circuitscript-ts/commit/cd8dbe3b618564b6fe9626a6062260077b06c810)Add Bill of Materials (BOM) generation feature
- 
- Implements comprehensive BOM generation system with support for configurable columns,
- component grouping, and CSV export. Users can now generate BOMs from CircuitScript
- schematics using the --bom flag.
- 
- Key changes:
- - Add BomGeneration module with CSV export functionality
- - Implement nested object property assignment for BOM configuration
- - Add document.bom.columns configuration in standard library
- - Support template strings in component descriptions with parameter substitution
- - Fix object property resolution to handle deeply nested assignments
- - Add --bom CLI flag with optional output path specification
- - Include component descriptions in standard library (resistors, LEDs)
- - Improve object toString() handling with JSON serialization fallback
- 
- Technical improvements:
- - Enhance trailer resolution in BaseVisitor for nested object access
- - Fix reference resolution to properly handle rootValue vs parentValue
- - Add trailerIndex tracking for nested property access
- - Update AnyReference type to support nested object traversal

[e68fc99](https://github.com/circuitscript/circuitscript-ts/commit/e68fc99cde3cdba1c852aa0e4dd77429b064a974)Added tests for ERC rules

[41ae916](https://github.com/circuitscript/circuitscript-ts/commit/41ae91680e4e3f61f7553efcd8c4e3727a683134)Improve ERC reporting with source location tracking and context
- 
- Enhances electrical rule checking (ERC) by adding source location tracking for components and wires, enabling precise error reporting. The system now shows line and column numbers when reporting unconnected pins and wires, making it easier to identify and fix issues. Also refactors wire handling to include wire objects in the sequence for better context tracking.

[ae1be9e](https://github.com/circuitscript/circuitscript-ts/commit/ae1be9e20c0acd6b43457ae5d632eb241b79b0d7)Add electrical rule checking system with unconnected pin detection
- 
- Implements ERC (Electrical Rule Check) framework to validate schematic connectivity:
- - Detect unconnected component pins and wire segments
- - Validate no-connect symbols are not placed on connected nets
- - Add PinId hash value method for improved comparison operations
- - Integrate rule checks into layout rendering pipeline
- 
- Updates graph edge handling to consistently use PinId types instead of raw numbers, improving type safety across wire routing logic.

[0ca1166](https://github.com/circuitscript/circuitscript-ts/commit/0ca11666ac60c9f84ced4682672fa3fd54de8009)Make electrical rule checking optional via --erc flag
- 
- Add command-line option to enable/disable ERC output, improving developer
- experience by reducing noise during normal development. Also improve code
- comments and documentation for component context tracking.

## [v0.1.23](https://github.com/circuitscript/circuitscript-ts/compare/v0.1.22...v0.1.23) - 2025-12-15

[9b9e0cf](https://github.com/circuitscript/circuitscript-ts/commit/9b9e0cf4c821ba335b560049b83e0b8daed6db00)Support multiple refdes annotations in at block headers
- 
- Modified grammar to allow repeated annotation comments in at block headers,
- enabling syntax like `at tmp: #= J1 #= J3`. Updated parser and visitor to
- handle multiple annotations in at block context.
- 
- Added test case script52.cst to verify annotation generation within at blocks
- including nested branches with multiple component instances.

## [v0.1.22](https://github.com/circuitscript/circuitscript-ts/compare/v0.1.21...v0.1.22) - 2025-12-14

[da35baa](https://github.com/circuitscript/circuitscript-ts/commit/da35baab3e08c457ca65eb8f3cdaa593c7572a71)Added missing test files
- Updated tests

[39e77f1](https://github.com/circuitscript/circuitscript-ts/commit/39e77f13581828470315b45b281aeab604fd2014)Add comprehensive refdes annotation tests for various scopes
- 
- This commit adds extensive test coverage for reference designator (refdes)
- annotation behavior across different execution contexts:
- 
- - script49.cst: Tests refdes generation in functions and nested loops
- - script50.cst: Tests refdes generation in 'at' blocks with multiple pins
- - script51.cst: Tests refdes generation in loops calling functions
- 
- Updated existing tests (script46, script47) to verify correct behavior
- when 'at' blocks are split and to ensure proper index tracking for
- underscore-suffixed refdes annotations in loop and while constructs.

[f583c32](https://github.com/circuitscript/circuitscript-ts/commit/f583c32c456d16720fe30cde322ca4ffd1c5380d)Fix refdes annotation index handling and add comprehensive tests
- 
- Updated the refdes annotation system to correctly generate reference
- designators for components within nested loops and function calls.
- This ensures components get proper sequential numbering without
- extraneous underscore characters.
- 
- Changes:
- - Fixed refdes indexing logic in BaseVisitor, RefdesAnnotationVisitor,
- and execute modules
- - Updated expected test outputs to reflect correct refdes format
- (R4_ instead of R4__, R4_1_1_1 instead of R4_1_1_1_)
- - Added script48 test case verifying refdes generation at top-level
- within loops and functions

## [v0.1.21](https://github.com/circuitscript/circuitscript-ts/compare/v0.1.20...v0.1.21) - 2025-12-13

[382063e](https://github.com/circuitscript/circuitscript-ts/commit/382063e080f4f09bd8a87abfa9626af01eacca8f)Add component reference designator (refdes) annotation system
- 
- Implemented a comprehensive refdes annotation system that:
- - Tracks component annotations throughout the AST
- - Links components to their parser contexts
- - Automatically assigns refdes (R1, C1, etc.) to components without explicit refdes
- - Adds annotation comments (#= R1) to source files preserving original formatting
- - Extends grammar to support annotation comment expressions
- - Added ComponentAnnotater class to manage refdes assignment
- - Added RefdesAnnotationVisitor to modify source files with annotations
- 
- Changes include grammar modifications to support #= annotations and visitor pattern enhancements to track component-context relationships.

[3d71576](https://github.com/circuitscript/circuitscript-ts/commit/3d71576abc45d322ad83240e3f5b96da83656079)Improve refdes annotation tracking with component context references
- 
- Replace single loopStack property with comprehensive ctxReferences array
- to track all component usage contexts. Add creationFlag to distinguish
- component creation from subsequent references, fixing refdes generation
- for components used both inside and outside loop structures.

[b4f17bf](https://github.com/circuitscript/circuitscript-ts/commit/b4f17bf64316fbf3e39891cf7c86adf278924118)Add automatic refdes annotation for components in loop structures
- 
- Implements smart reference designator (refdes) annotation for components
- created within while and for loops. Components in loops now receive indexed
- refdes labels (e.g., R1_1, R1_2) that track their position in the loop.
- 
- Key changes:
- - Track loop context and iteration index in execution engine
- - Store loop stack information in ClassComponent instances
- - Generate indexed refdes with placeholder support for nested loops
- - Update annotation visitor to handle placeholder refdes syntax

[5e814bc](https://github.com/circuitscript/circuitscript-ts/commit/5e814bcbf28d5d680d758f435af0fcc33bac93db)Extend refdes annotation to support function call indexing
- 
- Updates the component reference designator (refdes) annotation system to
- track both loop iterations and function invocations. Renames loopStack to
- indexedStack to better reflect its broader use for tracking execution
- contexts including loops and function calls.
- 
- Key changes:
- - Rename loopStack to indexedStack throughout the codebase
- - Track function call count within scopes for refdes generation
- - Update ComponentAnnotater to handle indexed refdes for both loops and functions
- - Add functionCallIndex to CFunctionOptions for tracking invocation count
- - Merge function scope components with proper indexed stack references

[e05dc10](https://github.com/circuitscript/circuitscript-ts/commit/e05dc1026d1374ac6af6908c3b797bf739e8c30e)Added tests for refdes annotation comment

[13eeb23](https://github.com/circuitscript/circuitscript-ts/commit/13eeb23216d88a49103a7522415917d553f604f0)Improve component indexing in refdes annotation system
- 
- Enhanced the reference designator annotation to properly index components
- when instantiated within loops and function calls. Components now receive
- sequential suffixes (e.g., R1_1, R1_2) to maintain unique identifiers while
- preserving the base reference name. Updated net naming to reflect the new
- component indexing scheme.
- 
- Changes include:
- - Enhanced RefdesAnnotationVisitor with function call index tracking
- - Improved component context reference tracking in helpers
- - Updated test fixtures to reflect new naming conventions
- - Refined CLI test expectations for indexed components

[2ecdfa0](https://github.com/circuitscript/circuitscript-ts/commit/2ecdfa040396f3f6e26b4485d9a4b999b251a7f9)Added support for parsing 'to' graph syntax for refdes annotation comment

[a0fca4e](https://github.com/circuitscript/circuitscript-ts/commit/a0fca4ee7f5b07cd1a9a0c4a2174e3dccd539dd8) fixed fetching of package version

## [v0.1.20](https://github.com/circuitscript/circuitscript-ts/compare/v0.1.19...v0.1.20) - 2025-11-01

[305c0cb](https://github.com/circuitscript/circuitscript-ts/commit/305c0cbdb22b9f29187388ca2b3ac1c1aca301f8) fixed bug where component is moved if connected outside of original frame
-  added test

## [v0.1.19](https://github.com/circuitscript/circuitscript-ts/compare/v0.1.18...v0.1.19) - 2025-10-05

[3903ca0](https://github.com/circuitscript/circuitscript-ts/commit/3903ca03d756855fdf81c1b8d4d77ca997f6c529) updated standard library to follow KiCad diode convention

## [v0.1.18](https://github.com/circuitscript/circuitscript-ts/compare/v0.1.17...v0.1.18) - 2025-10-04

[e4372a5](https://github.com/circuitscript/circuitscript-ts/commit/e4372a59a76d09e189bb813c65b524bc4cf0b2ab)Improve net naming with component reference designators
- 
- Refactored net naming system to automatically rename auto-generated nets
- with descriptive names based on the first connected component and pin.
- Nets with priority 0 (system-generated) are now named using the pattern
- NET-(RefDes-PinId) for better readability in netlists and exports.
- 
- Also moved component annotation to occur before net operations in the
- rendering pipeline for proper initialization ordering.

[298dedd](https://github.com/circuitscript/circuitscript-ts/commit/298dedd62599263d3f41048d4b3a5523055a00e5)Refactor output format handling with extensible handler pattern
- 
- Introduced ParseOutputHandler abstract class to support multiple output
- formats through a plugin-like architecture. Extracted KiCad netlist
- generation into KicadNetListOutputHandler and moved it to execute before
- rendering. Split renderScript into renderScript and renderScriptCustom to
- allow custom output handlers while maintaining backward compatibility.

[9340843](https://github.com/circuitscript/circuitscript-ts/commit/9340843b7eb0ab8403029738fbfe2e7d31897708) fixed minor issues for parse output handler

## [v0.1.17](https://github.com/circuitscript/circuitscript-ts/compare/v0.1.16...v0.1.17) - 2025-10-02

[0c2f122](https://github.com/circuitscript/circuitscript-ts/commit/0c2f122fb3eb3d86bd915450bca91cf018012e90)Convert PinId from type to class for better type safety
- 
- - Replace PinId type union with PinId class containing value and type
- - Add instance methods: getValue(), getType(), isNumeric(), isString(), toString(), equals()
- - Add static methods: from() and isPinIdType() for convenient creation
- - Update all PinId references throughout codebase to use class methods
- - Enhance pin comparison logic to use equals() method instead of primitive equality
- - Update ClassComponent pin methods to work with PinId objects
- - Modify ExecutionScope to handle PinId objects in net operations
- - Update symbol rendering to use PinId.toString() for display
- - Add validation in PinId constructor for type safety
- - Create getPinDefinition helper for Map&lt;PinId, PinDefinition&gt; lookups
- 
- This refactoring improves type safety and provides a more robust foundation
- for pin identification while maintaining backward compatibility.

[ef95969](https://github.com/circuitscript/circuitscript-ts/commit/ef95969b20e6711cb29b546bf94666afeba9d59c)Add support for string-based pin IDs and enhance symbol rendering
- 
- - Implement PinId type supporting both string and numeric pin identifiers
- - Update pin definition system to handle mixed pin ID types
- - Enhance symbol drawing to render string pin IDs correctly
- - Add new test cases for string pin IDs and custom graphics
- - Update arrange prop handling to support string-based pins
- - Improve pin positioning and display in custom symbols
- - Add net_type parameter to std.cst net() function
- - Fix pin ID conversion and display throughout the codebase
- 
- This enables more flexible component definitions with named pins
- like "A1", "VCC", "GND" instead of just numeric identifiers.

[b7d0114](https://github.com/circuitscript/circuitscript-ts/commit/b7d0114d500affc2d91acb20f2d990fff306dcdd) added code for solving for resistances at nodes

[6c24150](https://github.com/circuitscript/circuitscript-ts/commit/6c24150593865284b94b1d5f966bee8c0421e13c) missed out ml-matrix package

## [v0.1.16](https://github.com/circuitscript/circuitscript-ts/compare/v0.1.15...v0.1.16) - 2025-09-26

[4139a40](https://github.com/circuitscript/circuitscript-ts/commit/4139a406c229b758a9d03fedb074fd0d071c7bcb)Add array indexing support and enhance expression parsing
- 
- - Implement array indexing syntax with bracket notation (e.g., array[index])
- - Add ArrayIndexExpr visitor method for array element access
- - Enhance atom_expr parsing with trailer_expr2 for property and array access
- - Improve assignment expressions to handle array index assignments
- - Add comprehensive test cases for nested arrays and function calls
- - Update ANTLR grammar to support bracket notation in expressions
- - Fix trailer resolution for complex property chains and array access
- - Add documentation for resolveTrailers and resolveVariable methods
- 
- The changes enable more sophisticated data manipulation with arrays and
- nested structures while maintaining backward compatibility.

[b0377a1](https://github.com/circuitscript/circuitscript-ts/commit/b0377a1ffb1a6e98dad0be49c9dd765f8e133a75)Refactor layout engine by extracting graph generation logic
- 
- - Create new NetGraph class to handle layout graph generation
- - Move graph creation logic from LayoutEngine to separate graph.ts module
- - Update LayoutEngine constructor to accept Logger parameter
- - Refactor generateLayoutGraph method to return graph and container frames
- - Update test files to use new NetGraph + LayoutEngine pattern
- - Improve separation of concerns between graph generation and layout
- - Maintain existing functionality while improving code organization
- 
- This refactoring makes the codebase more modular and easier to test
- by separating graph construction from layout computation.

## [v0.1.15](https://github.com/circuitscript/circuitscript-ts/compare/v0.1.14...v0.1.15) - 2025-09-23

[e1038e8](https://github.com/circuitscript/circuitscript-ts/commit/e1038e8344b547c27207053376463452222ff989) updated merge wire code to generate lines besides segments
-  updated tests

[7ceeb7b](https://github.com/circuitscript/circuitscript-ts/commit/7ceeb7b1485969db9dd2e56304805e8737f5d2a3) fixed tests

## [v0.1.14](https://github.com/circuitscript/circuitscript-ts/compare/v0.1.13...v0.1.14) - 2025-09-21

[195886b](https://github.com/circuitscript/circuitscript-ts/commit/195886bc14daeee0d1681dae60e46522a0277f96) fixed issue with closing path blocks
-  renamed indentLevel to scopeLevel
-  added test

## [v0.1.13](https://github.com/circuitscript/circuitscript-ts/compare/v0.1.12...v0.1.13) - 2025-09-21

[8973952](https://github.com/circuitscript/circuitscript-ts/commit/89739520b4aa81cb28d647c89bc80983afc29962) minor clean up to break and continue handling
-  added test for function return value and reference

[bec9c73](https://github.com/circuitscript/circuitscript-ts/commit/bec9c73164f9cff7d8750af63aedfe09f2f4e420) cleaned up function return references

## [v0.1.12](https://github.com/circuitscript/circuitscript-ts/compare/v0.1.11...v0.1.12) - 2025-09-19

[49f0620](https://github.com/circuitscript/circuitscript-ts/commit/49f06200b6dee27ddad0a70700996f2c5b633b01) improved flexibility of path blocks
-  missed out library name change

[f08085e](https://github.com/circuitscript/circuitscript-ts/commit/f08085ebc20a32d873c0460ecd5e980cfe6c55b4) added net graphic properties: colors
-  improved LHS references
-  updated tests

[db29d56](https://github.com/circuitscript/circuitscript-ts/commit/db29d563752d8f7d25ab25a113616d1c5c8ed930) changed lib.cst to std.cst

[7f7cf84](https://github.com/circuitscript/circuitscript-ts/commit/7f7cf84e42d72c8284de3d1b966741ccc552624f) fixed bug when setting component instance parameters
-  added test

[e00e764](https://github.com/circuitscript/circuitscript-ts/commit/e00e7644920da801993f4c6036d4dcac74ccc562) when net params are accessed, access the global net params
-  added test to verify setting of net params

## [v0.1.11](https://github.com/circuitscript/circuitscript-ts/compare/v0.1.10...v0.1.11) - 2025-09-10

[0b42fe6](https://github.com/circuitscript/circuitscript-ts/commit/0b42fe6872eb8acce269815537984131cc4dfb97) added data expression parsing for pin selection
-  updated circle rendering
-  added tests
-  fixed validation and semantic parsing language server

## [v0.1.10](https://github.com/circuitscript/circuitscript-ts/compare/v0.1.9...v0.1.10) - 2025-09-08

[edd9e28](https://github.com/circuitscript/circuitscript-ts/commit/edd9e2880781971b594fd20357f6a02a7feeaf37) added arraySet method

## [v0.1.9](https://github.com/circuitscript/circuitscript-ts/compare/v0.1.8...v0.1.9) - 2025-09-07

[9cc5283](https://github.com/circuitscript/circuitscript-ts/commit/9cc52837f800c7cd564223bdb138ed8fda48a573) added more validations for create component pins and arrange properties
-  added initial warnings handling

## [v0.1.8](https://github.com/circuitscript/circuitscript-ts/compare/v0.1.7...v0.1.8) - 2025-09-05

[2c6e527](https://github.com/circuitscript/circuitscript-ts/commit/2c6e5274f66165691f63587f82df1fd4c6179a64) fixed bug caused by re-definition of edge
-  added test to catch edge replacement issue

[66367bd](https://github.com/circuitscript/circuitscript-ts/commit/66367bd83dcdab5cc8092ac112e8329124e86b24) fixed layout bug for first node

## [v0.1.7](https://github.com/circuitscript/circuitscript-ts/compare/v0.1.6...v0.1.7) - 2025-08-17

[4af9e39](https://github.com/circuitscript/circuitscript-ts/commit/4af9e39a1cfa3b239d77f277098e062657e21450) version bump

## [v0.1.6](https://github.com/circuitscript/circuitscript-ts/compare/v0.1.5...v0.1.6) - 2025-08-17

[dab3980](https://github.com/circuitscript/circuitscript-ts/commit/dab3980750c303bcd04f16ba797fe02d7f03f142)Refactor symbol validation architecture and enhance language server support
- 
- Major architectural improvements to the symbol validation system:
- 
- - **Modularize validation system**: Move SymbolValidatorVisitor to dedicated src/validate/ directory
- - **Enhance semantic highlighting**: Improve LSP semantic tokens with built-in method detection
- - **Improve symbol resolution**: Better handling of built-in functions and scope resolution
- - **Add comprehensive documentation**: Document SemanticTokenVisitor and SymbolValidatorVisitor with Doxygen
- - **Update test infrastructure**: Align test expectations with new validation architecture
- - **Strengthen type safety**: Enhanced parameter handling in function definitions
- 
- These changes improve code organization, enhance language server capabilities, and provide
- better developer experience for CircuitScript development tools.

[133d0a4](https://github.com/circuitscript/circuitscript-ts/commit/133d0a4343916028beb1725e3f895b5c58e45d36) used async methods for file import handling

[786bf7c](https://github.com/circuitscript/circuitscript-ts/commit/786bf7c8deffc8026385d976a4f76f99cc884a3d)Enhance error handling architecture with comprehensive token ranges and runtime validation
- 
- - Update BaseError and all error classes to support start/end token ranges for precise source location tracking
- - Refactor OnErrorHandler signature to prioritize message and context parameters
- - Introduce RuntimeExecutionError class with token-based constructor for immediate execution halt
- - Enhance validation functions (validateString, validateBoolean, validateNumeric) to accept value-first parameter ordering
- - Improve error propagation throughout parsing pipeline with consistent token range reporting
- - Consolidate error handling in renderScript to return unified BaseError array
- - Add comprehensive runtime validation to getPortSide method with detailed error context

[4084ac4](https://github.com/circuitscript/circuitscript-ts/commit/4084ac4982bace6f69b7b15631aeffe6afb8c05e) cleaned up error parsing

[cc6d303](https://github.com/circuitscript/circuitscript-ts/commit/cc6d303dfe43f11c98a54681bb8bca0ead5f5790) moved out script environment into another file

[982044d](https://github.com/circuitscript/circuitscript-ts/commit/982044d5c7025096e5ff3e54f2306085d1352cec)Implement async file operations and improve wire merging logic
- 
- - Update import handling to use async file operations in BaseVisitor
- - Add visitAsync method and async import processing at script start
- - Enhance wire merging algorithm with better intersection handling
- - Add support for complex multi-wire merging scenarios
- - Improve error reporting with RuntimeExecutionError consistency
- - Add comprehensive test cases for wire overlapping and splitting
- - Update geometry logic to handle complex wire intersections correctly
- 
- The async changes maintain compatibility while improving I/O performance.
- Wire merging improvements fix visual artifacts in complex routing scenarios.

[aa0bc62](https://github.com/circuitscript/circuitscript-ts/commit/aa0bc62446885e75f80a4795697c21bcac9b4792)Refactor visitor architecture with environment abstraction for cross-platform compatibility
- 
- - Replace direct fs module usage with NodeScriptEnvironment abstraction in BaseVisitor
- - Update all visitor constructors to accept environment parameter for file system operations
- - Add NodeScriptEnvironment class with configurable file system methods and path resolution
- - Enhance SemanticTokensVisitor and SymbolValidatorVisitor to support environment injection
- - Enable browser and custom environment support through pluggable file system interface
- - Maintain ESM import compatibility with .js extensions throughout codebase
- - Consolidate path utilities and environment detection for better cross-platform support

[1f59921](https://github.com/circuitscript/circuitscript-ts/commit/1f59921c24dc43e873f4d3ff74c1cad202adb35f)Fix ESM/CJS dual module compatibility and environment abstraction
- 
-  Update svgdom to ESM-only version (0.1.22) with dynamic imports
-  Configure Jest for ESM support with experimental VM modules
-  Fix testCLI to use ESM build and correct figlet imports
-  Implement stack trace-based directory resolution for cross-platform compatibility
-  Refactor NodeScriptEnvironment to use module-relative paths instead of current directory
-  Update build process to include asset copying and dual-format support
-  Fix import resolution for built-in modules and default library paths

[2206299](https://github.com/circuitscript/circuitscript-ts/commit/22062993db98d6eb0cbf6d71c8145f295211575d)Refactor SVG environment management to use singleton pattern
- 
- - Move SVG window creation from global functions to NodeScriptEnvironment class
- - Implement singleton pattern for NodeScriptEnvironment with getInstance() method
- - Replace prepareSVGEnvironment and getCreateSVGWindow global functions with class methods
- - Update all files to use environment singleton instead of direct function imports
- - Consolidate text measurement canvas into environment class as reusable resource
- - Remove redundant prepareSVGEnvironment calls from test files
- - Maintain backward compatibility through environment setup in main entry points
- 
- This refactoring improves code organization by centralizing SVG-related functionality
- within the environment class and ensures consistent SVG setup across the application.

[db8f6c4](https://github.com/circuitscript/circuitscript-ts/commit/db8f6c44e3e6ded1af96192e6ffcdb4d137d778f) moved current dir resolving and getting default libs path into script environment

[2fe3623](https://github.com/circuitscript/circuitscript-ts/commit/2fe36238f9c17a80fd4faf927abff2846685cebc) fixed import to work for esm

[3ec5b6d](https://github.com/circuitscript/circuitscript-ts/commit/3ec5b6dc649a105484d4a07d2f94750c01382247) patch build:release command
-  version bump to 0.1.6

[467857a](https://github.com/circuitscript/circuitscript-ts/commit/467857a98931df1a20dd6505577f3f459e1c39bc) added token information to errors

[2c880e3](https://github.com/circuitscript/circuitscript-ts/commit/2c880e3c0770d361688301118bf2c6f3d937d2f5) changed import svgdom method to avoid cjs issues
-  missed out validate update

[d1eacef](https://github.com/circuitscript/circuitscript-ts/commit/d1eacefc2e168f36002457fb4b3d94494bae9e09) added missed out print from built in methods list
-  moved this-file package into method

[456df37](https://github.com/circuitscript/circuitscript-ts/commit/456df37c8a19dc8f758141d95ef7db5407740958) added test for both cjs and esm modules

[97c6730](https://github.com/circuitscript/circuitscript-ts/commit/97c673000be033acea09c40c09e5caa855b3bd1c) list out tests to avoid jest issue

## [v0.1.5](https://github.com/circuitscript/circuitscript-ts/compare/v0.1.4...v0.1.5) - 2025-07-26

[ddbb842](https://github.com/circuitscript/circuitscript-ts/commit/ddbb842a1820b57edcf98fd4ef08fc78078c923b) added resolve for component pin net
-  cleaned up delimiter
-  fixed component clone missing parameter
-  updated tests

[bdf2700](https://github.com/circuitscript/circuitscript-ts/commit/bdf27005711f64c5ca0032a68249c8178975a8a9) backup updated example

[b5dab41](https://github.com/circuitscript/circuitscript-ts/commit/b5dab41a2512cb351f06a3ff47b98de42be191a9) add point for branch blocks
-  limit decimal places for text sizing
-  updated tests
-  minor layout fixes

[4f232db](https://github.com/circuitscript/circuitscript-ts/commit/4f232db2e0fbba19f7e0bd10808c67c78af053c8) backup

[be11bef](https://github.com/circuitscript/circuitscript-ts/commit/be11bef7f625dac92e8d08c2892b68e0e2f53d67) cleaned up builtin methods

## [v0.1.4](https://github.com/circuitscript/circuitscript-ts/compare/v0.1.3...v0.1.4) - 2025-05-28

[eb1265c](https://github.com/circuitscript/circuitscript-ts/commit/eb1265c36781276d39cc930e500baeaece568763) changed default frame layout direction

## [v0.1.3](https://github.com/circuitscript/circuitscript-ts/compare/v0.1.2...v0.1.3) - 2025-05-27

[24be729](https://github.com/circuitscript/circuitscript-ts/commit/24be729e35be8d7c92619c5a5d03d953b300612f) cleanups

[5667922](https://github.com/circuitscript/circuitscript-ts/commit/56679228a691265bb4751a60136cce1a26990d6c) cleaned up output decimal places
-  fixed tests

[4a0c523](https://github.com/circuitscript/circuitscript-ts/commit/4a0c5232208b60869219faee9b684d114bfd6095) initial flex box implementation for row
-  added avoid area for frame info/title area

[3f79b0c](https://github.com/circuitscript/circuitscript-ts/commit/3f79b0cf91a1d0478b975d6edacb87ebe39520a9) added flex arrangement for column
-  updated test

[38f513d](https://github.com/circuitscript/circuitscript-ts/commit/38f513de2db16605369f1171a7bb8b9ce125c632) updated keepout class name
-  cleaned up decimal places output

[020ae57](https://github.com/circuitscript/circuitscript-ts/commit/020ae57d5a4c3fa6c5262429d17fec114c274f48) changed existing rect definition to crect (centered rect)

## [v0.1.2](https://github.com/circuitscript/circuitscript-ts/compare/v0.1.1...v0.1.2) - 2025-03-08

[c54cd01](https://github.com/circuitscript/circuitscript-ts/commit/c54cd013bcf5d3e043a1475222add5b24dc2fb4f) cleaned up at/to syntax

[aa43d83](https://github.com/circuitscript/circuitscript-ts/commit/aa43d839c9be89b60df64b7bcb2467a6bb87b46e) improved label/text rendering with angle
-  updated tests

[5a07d74](https://github.com/circuitscript/circuitscript-ts/commit/5a07d74c42d9f4e88b119719155ce75ca3317c34) refactor cleanups

[5ccf30e](https://github.com/circuitscript/circuitscript-ts/commit/5ccf30e84a08c92694d4c8f95ddc081f7545ad3b) fixed logical operators and added tests
-  cleanups

[132ed5d](https://github.com/circuitscript/circuitscript-ts/commit/132ed5d2c983b9483e8b02dbbe8c81cd7da2d005) clean up functions, added documentation

[3e832ee](https://github.com/circuitscript/circuitscript-ts/commit/3e832ee45e3dbce3857f36a80bc6940c0ed12e2d) improved text vertical alignment
-  updated tests

[ce4f9a8](https://github.com/circuitscript/circuitscript-ts/commit/ce4f9a8eeaadd4faa6888414d35bba5813dbd70c) support white space in text

[f78e3b1](https://github.com/circuitscript/circuitscript-ts/commit/f78e3b11d7ac5a18a84d5beb0fa842d0ce7a7f63) fixed bug

## [v0.1.1](https://github.com/circuitscript/circuitscript-ts/compare/v0.1.0...v0.1.1) - 2025-02-26

[a598b8d](https://github.com/circuitscript/circuitscript-ts/commit/a598b8d430b1b4265d480411ab3af8b8c53e3e24) integration with big.js for more accurate number handling

## [v0.1.0](https://github.com/circuitscript/circuitscript-ts/compare/v0.0.38...v0.1.0) - 2025-02-02

[0bd1374](https://github.com/circuitscript/circuitscript-ts/commit/0bd1374e99f8d5a6a8088b62744fcfb1f897005c) changed create graphic syntax to include parameter
-  updated lib and tests for variable references in graphic exprs

[6ce01d7](https://github.com/circuitscript/circuitscript-ts/commit/6ce01d7e4d7a8c33c746981c9217163d4afa689a) improved error reporting
-  fixed reference issues

[6990bf7](https://github.com/circuitscript/circuitscript-ts/commit/6990bf711ee897542f3220f36a9f733d1236f435) cleaned up graphic variables
-  updated tests
-  updated lib to include simple title block in frames

[290cfa9](https://github.com/circuitscript/circuitscript-ts/commit/290cfa9fa206a55ade9d39a7f9425bbd6fc8c697) changed graphic expr to be evaluated lazily as a callback

[c61b4f0](https://github.com/circuitscript/circuitscript-ts/commit/c61b4f08303c86a0c982edb71cf8eda7989e8ac7) updated changelog

[5dd90bf](https://github.com/circuitscript/circuitscript-ts/commit/5dd90bf6d0298a3866223561979b143aac564a4a) updated frame component params with frame params

## [v0.0.38](https://github.com/circuitscript/circuitscript-ts/compare/v0.0.37...v0.0.38) - 2025-01-15

[4a4c0bb](https://github.com/circuitscript/circuitscript-ts/commit/4a4c0bbe4a66ac3f571131914fbed4dc809da5e0) support 'and', 'or' and 'not' text as operators
-  added test

## [v0.0.37](https://github.com/circuitscript/circuitscript-ts/compare/v0.0.36...v0.0.37) - 2024-12-29

[7e5046a](https://github.com/circuitscript/circuitscript-ts/commit/7e5046a081cec3f0bc4ec57653a0cbcaab481ac4) changed kicad output method

[b82f3fb](https://github.com/circuitscript/circuitscript-ts/commit/b82f3fbeabfa748c15324853c19487fd75ca9c39) updated changelog

## [v0.0.36](https://github.com/circuitscript/circuitscript-ts/compare/v0.0.35...v0.0.36) - 2024-12-29

[6e6d7be](https://github.com/circuitscript/circuitscript-ts/commit/6e6d7be9b02a8b992d8acbb3a6710f178a683cf6) updated changelog format

[0011685](https://github.com/circuitscript/circuitscript-ts/commit/001168534a792001bac7b6f9f592ff0afddb2842) added more frame methods to draw sheets
-  tidied up sheet naming
-  updated tests

[dfb78f7](https://github.com/circuitscript/circuitscript-ts/commit/dfb78f75f02884b517931979414673acc381a27c) updated main for loop to support enumerate
-  updated tests

[7e0bc25](https://github.com/circuitscript/circuitscript-ts/commit/7e0bc25fb6e1fec61830e2ca05652f6aef612b47) moved builtin methods to separate file
-  refactor to builtin methods handling

## [v0.0.35](https://github.com/circuitscript/circuitscript-ts/compare/v0.0.34...v0.0.35) - 2024-12-28

[b7312a5](https://github.com/circuitscript/circuitscript-ts/commit/b7312a570ce50f4a540adb6162afbaa36b9553d2) added change log

## [v0.0.34](https://github.com/circuitscript/circuitscript-ts/compare/v0.0.32...v0.0.34) - 2024-12-28

[a117e9a](https://github.com/circuitscript/circuitscript-ts/commit/a117e9a72e4a5b178df6225e3f19415ab9307bc6) added operator assignment
-  updated tests

[530f6b1](https://github.com/circuitscript/circuitscript-ts/commit/530f6b1d4c76642550f24f6fc1be343b46c3b886) added simple tests for while, for and continue

[fd65e32](https://github.com/circuitscript/circuitscript-ts/commit/fd65e327585ff0b9efe83ee46bd7cca36aa295c7) added support for while loop

[3df52b9](https://github.com/circuitscript/circuitscript-ts/commit/3df52b909ef52b1a2d120fd7b375a8f37a5d85b9) added for command in graphcis expressions
-  added enumerate function
-  updated tests

[64ab9c1](https://github.com/circuitscript/circuitscript-ts/commit/64ab9c19b52c7b1fc5fdc9cd59c70e971e1df0cd) removed blank expr from grammar
-  added simple array

[1b7c22c](https://github.com/circuitscript/circuitscript-ts/commit/1b7c22cd5bf1aacb9713b018b208d36b86f56c45) improved support for pdf output
-  added 'sheet' keyword for separate sheets

[5f12400](https://github.com/circuitscript/circuitscript-ts/commit/5f124000f3b5c7f447c4eec10f6c6be87a9321ba) changed sheet frames to be defined in terms of component object
-  fixed undeclared reference bugs
-  updated tests

[032c759](https://github.com/circuitscript/circuitscript-ts/commit/032c759cca9750d157d98b311a15272628345179) support multi page PDF output

[5d0d3df](https://github.com/circuitscript/circuitscript-ts/commit/5d0d3df40ade543852bee818c8298d6370a15583) added more while loop tests

[d0ae511](https://github.com/circuitscript/circuitscript-ts/commit/d0ae5119238a644963e5ef9f8d90852c4ac08dd7) updated tests for sheet command
-  fixed pdf output if sheet not defined
-  updated tests

[738ab5c](https://github.com/circuitscript/circuitscript-ts/commit/738ab5c60e0c29247346e8459f3a611f5f0c5647) fixed bug in pdf output rendering
-  updated tests

[53438cf](https://github.com/circuitscript/circuitscript-ts/commit/53438cf1a151ce08d46cf34b9df21d986d7e1d96) added range function
-  added tests for range function

## [v0.0.32](https://github.com/circuitscript/circuitscript-ts/compare/v0.0.31...v0.0.32) - 2024-12-02

[d568819](https://github.com/circuitscript/circuitscript-ts/commit/d56881985a5b181885c0e62dc2e54d6c2b2d59b0) backup

[6dd9eec](https://github.com/circuitscript/circuitscript-ts/commit/6dd9eecf1e652db88e166071e5d04e5c53af31fb) added pdf output
-  updated tests

[045e224](https://github.com/circuitscript/circuitscript-ts/commit/045e224a0a0e0e8d54c4c5d6013d354c68d3758c) fixed bug with auto wires
-  added tests

## [v0.0.31](https://github.com/circuitscript/circuitscript-ts/compare/v0.0.30...v0.0.31) - 2024-11-28

[4faa3f7](https://github.com/circuitscript/circuitscript-ts/commit/4faa3f751fb96519ec39a22e2eb1cc23d696b654) backup font

## [v0.0.30](https://github.com/circuitscript/circuitscript-ts/compare/v0.0.29...v0.0.30) - 2024-11-27

[60dba2b](https://github.com/circuitscript/circuitscript-ts/commit/60dba2b8a5b03053f9f36b8e115954fd9aade347) wrap indented expressions in block

[dcf25b6](https://github.com/circuitscript/circuitscript-ts/commit/dcf25b65ac2a6c05a59bac80975b266e196fc70e) added initial support for modules
-  changed component type to module in library

[19e7cf1](https://github.com/circuitscript/circuitscript-ts/commit/19e7cf1bfbaee96414df298d391522329dd271e5) change font sizing to be based on mils
-  updated lib.cst
-  updated tests, moved svg outputs to another folder

[9bfc6f4](https://github.com/circuitscript/circuitscript-ts/commit/9bfc6f48ad209478dcb83c21a408ba13003a3d05) added tests for modules

[fc25211](https://github.com/circuitscript/circuitscript-ts/commit/fc2521117fbbc6477cc7e1d086ac95858a1b787d) changed internal units to mm
-  set default user code units to mils
-  updated tests to mils

[4147e33](https://github.com/circuitscript/circuitscript-ts/commit/4147e336dca4c635b8801b83f97a1c62d4d89f8d) changed font to Arial to fix rendering issues
-  added support for ports

[0741db6](https://github.com/circuitscript/circuitscript-ts/commit/0741db6be4ca65f1b3dc23110819cfe738bc2840) backup for integrating mm and mils units

[3aec157](https://github.com/circuitscript/circuitscript-ts/commit/3aec157e8571437fd88be5fbd4aa1904a3968825) updated module creation scope
-  fixed module component namespace
-  updated tests

[685d31f](https://github.com/circuitscript/circuitscript-ts/commit/685d31f6b6e2a277221c69d48d334a656f83e75d) fixed issue with extra wire junctions and warnings about component placement

[e368cfd](https://github.com/circuitscript/circuitscript-ts/commit/e368cfddba7b74e5f27bf00bcbf0772928d606b9) added error for auto wire length case
-  updated test

[85adee0](https://github.com/circuitscript/circuitscript-ts/commit/85adee094613c2bdfb13d6bccd6198e6691b60b2) fixed orientation bug in initial at command
-  changed global colors

[0571b32](https://github.com/circuitscript/circuitscript-ts/commit/0571b321ed3358a8c17a8ef5e328038d6e5c92e5) fixed component naming issue
-  updated test

## [v0.0.29](https://github.com/circuitscript/circuitscript-ts/compare/v0.0.28...v0.0.29) - 2024-10-18

[a7f5a57](https://github.com/circuitscript/circuitscript-ts/commit/a7f5a5793f7bdeb77fe66ba921a4c5bcd6e95d74) updated color scheme
-  updated tests

## [v0.0.28](https://github.com/circuitscript/circuitscript-ts/compare/v0.0.27...v0.0.28) - 2024-10-17

[2d8d9f2](https://github.com/circuitscript/circuitscript-ts/commit/2d8d9f20a0091ec3731df169fd8645ca3b21ef2c) fixed not fitted cross placement
-  fixed tests
-  updated lib

## [v0.0.27](https://github.com/circuitscript/circuitscript-ts/compare/v0.0.26...v0.0.27) - 2024-10-17

[2b8322f](https://github.com/circuitscript/circuitscript-ts/commit/2b8322f6f328347864407abc49f27fca025f085f) added textbox as parent of label geometry

[f09de7d](https://github.com/circuitscript/circuitscript-ts/commit/f09de7d62a8c52c2afcd9f1dbf476510b6c32aef) generate pin positions for symbol custom
-  added test

[07c1912](https://github.com/circuitscript/circuitscript-ts/commit/07c19123bcf262f23b58841d7ad37c02c0e3c436) updated execute engine to layout components based on connect wire orientation
-  added tests

[3298ad5](https://github.com/circuitscript/circuitscript-ts/commit/3298ad52248d6d87474205f9dcd1e67bc5f756b5) set modifiers to have priority over wire orientation
-  fixed tests

[6a28b8a](https://github.com/circuitscript/circuitscript-ts/commit/6a28b8a6b5248091ec44745f4bc618c7c5d2b25b) fixed arc drawing bug
-  added test

[d8e92c2](https://github.com/circuitscript/circuitscript-ts/commit/d8e92c2dac90971c48e26dc3fe589dbb9431c805) added test for text graphic expr command
-  fixed tests

[792de12](https://github.com/circuitscript/circuitscript-ts/commit/792de12bf81c33a6e8a240c0405a40d086adeeb2) added handling of keywords for function calls

[ea0216c](https://github.com/circuitscript/circuitscript-ts/commit/ea0216c116e4a5f9519babebd29f4208ce3d0969) added anchor modifier
-  added tests

[778e8b9](https://github.com/circuitscript/circuitscript-ts/commit/778e8b97ad74e3ee96b90748454299b3bbb0518c) fixed component cloning issues
-  fixed tests
-  changed component orientation to flip

[b06bd7d](https://github.com/circuitscript/circuitscript-ts/commit/b06bd7d1836145a2e9e3e9421275b889587b1f2b) fixed wire orientation for auto wires

## [v0.0.26](https://github.com/circuitscript/circuitscript-ts/compare/v0.0.25...v0.0.26) - 2024-08-28

[0b82f1a](https://github.com/circuitscript/circuitscript-ts/commit/0b82f1a0d1b3705938298c9b4cf14d94f9c2e27d) added comparison and logical operators
-  updated tests

[2cf8c67](https://github.com/circuitscript/circuitscript-ts/commit/2cf8c6739c9c4658217a0fada09fc1802253d358) added copy main param to create component
-  updated tests

[a07e963](https://github.com/circuitscript/circuitscript-ts/commit/a07e963c292ddf312ffc7b8b465ed585e824a014) updated cli command format
-  added test for kicad export format and missing footprints

[826352a](https://github.com/circuitscript/circuitscript-ts/commit/826352a7d82509a98e44161fa8dad191c1014cdf) updated license info

[b9be16a](https://github.com/circuitscript/circuitscript-ts/commit/b9be16a933199a7cfac21077a745490f53f89151) removed __is_net
-  updated tests

[80374e6](https://github.com/circuitscript/circuitscript-ts/commit/80374e6fe5250d3bb26bc0140946d0f7b4b1af8d) renamed sub_expr to graphic_expr

[b0a8204](https://github.com/circuitscript/circuitscript-ts/commit/b0a8204a7f371d7e7a7d7831c6fdd755a7ad54fd) updated handling of reference type for pin type

[5deb2cd](https://github.com/circuitscript/circuitscript-ts/commit/5deb2cd3a18244a1e9720daf4b0a0e7957072fae) removed -f flag for cli

[7089606](https://github.com/circuitscript/circuitscript-ts/commit/7089606c3ec6d817104d65052a85cc356d246716) fixed handling of null component or pin

## [v0.0.25](https://github.com/circuitscript/circuitscript-ts/compare/v0.0.24...v0.0.25) - 2024-08-04

[0334eb8](https://github.com/circuitscript/circuitscript-ts/commit/0334eb8d99140f2dc224128619f83f7a40448101) changed antlr4 runtime to antlr4ng
-  updated code and tests for antlr4ng

[94212f3](https://github.com/circuitscript/circuitscript-ts/commit/94212f32d097cc789ee9ed4914f7d2ef879c9b75) initial version of symbol validator parser
-  updated wire expression handling

[60e8289](https://github.com/circuitscript/circuitscript-ts/commit/60e828909f4d0742c3b90d860ac55dc029204dce) added flipX flipY commands
-  updated tests

[8bad76b](https://github.com/circuitscript/circuitscript-ts/commit/8bad76b9cdfb797a6abaafdb285a13455dab4eed) backup

[85c0fed](https://github.com/circuitscript/circuitscript-ts/commit/85c0fed0c15c08f272bdac336c2d5b0c965d039f) updated syntax for component modifiers
-  updated tests

[2d7a845](https://github.com/circuitscript/circuitscript-ts/commit/2d7a845e24afdd442367ed662ed9549c4dc3d462) added semantic token visitor
-  minor cleanups

[77d4351](https://github.com/circuitscript/circuitscript-ts/commit/77d4351e736748c66b8c89af4ec6f4d8c7e81112) changed from return values to storing in map

[1f6564e](https://github.com/circuitscript/circuitscript-ts/commit/1f6564e7cd9f74e4702c7d3cf6320e910c462a7e) cleanups

[30e2c73](https://github.com/circuitscript/circuitscript-ts/commit/30e2c73e42c0ded5a40d68191e180fab8046017f) updated symbol validation
-  updated tests
-  renamed logging function to log

[09ac372](https://github.com/circuitscript/circuitscript-ts/commit/09ac372daa0a6fcb8a6ab7317cb6d1a9a2ace7aa) added tests for symbol validation

[01a34e5](https://github.com/circuitscript/circuitscript-ts/commit/01a34e55f81154c1e4c4746d27dac96314662902) error handling cleanup
-  added launch.json
-  fixed comments in lib.cst

[f5816e7](https://github.com/circuitscript/circuitscript-ts/commit/f5816e7bc3285e6e7d6a1f85886f00c777897493) backup examples

[1d09e93](https://github.com/circuitscript/circuitscript-ts/commit/1d09e93d9044eb854dbb4fdcf4e5c8e4b1f35fdd) clean up tools path fetching
-  update package json list of files

[2ef31ef](https://github.com/circuitscript/circuitscript-ts/commit/2ef31efe072b832f418eec1581be78f70a466ce5) improved scripts that start with `add` or `wire` commands
-  updated tests

## [v0.0.24](https://github.com/circuitscript/circuitscript-ts/compare/v0.0.23...v0.0.24) - 2024-07-10

[fd1e5c6](https://github.com/circuitscript/circuitscript-ts/commit/fd1e5c69626b6a7aee5bbe4e80322d3f3a35d438) updated release configs
-  update gitlab ci config

## [v0.0.23](https://github.com/circuitscript/circuitscript-ts/compare/v0.0.22...v0.0.23) - 2024-07-10

[a9bec24](https://github.com/circuitscript/circuitscript-ts/commit/a9bec24884856a855f8247dc7119ab4599d3494c) got tests working again with cjs

[3becc96](https://github.com/circuitscript/circuitscript-ts/commit/3becc964bf8bc00abc8ed78267efe5adac73362e) moved frame into keyword
-  fixed wrong char for comment in lib.cst

[cc9c1ca](https://github.com/circuitscript/circuitscript-ts/commit/cc9c1cad4718315b3d6c2b97dd11305086323c18) minor typing fixes

[3b8576e](https://github.com/circuitscript/circuitscript-ts/commit/3b8576e9bf5340a9fd92c6a60a43b31042d639e4) parse comments as tokens
-  fixed svgdom import for commonjs

[918ab2e](https://github.com/circuitscript/circuitscript-ts/commit/918ab2e284e0e978f91e78b538c01271a1291434) initial semantic parsing

[352dabe](https://github.com/circuitscript/circuitscript-ts/commit/352dabeac5e5969e2d08f477583954a798403a27) added tsconfigs for mjs and cjs
-  updated tests

[ffa4adb](https://github.com/circuitscript/circuitscript-ts/commit/ffa4adb994033230601c36976750ee8fa7393438) updated semantic tokens

## [v0.0.22](https://github.com/circuitscript/circuitscript-ts/compare/v0.0.21...v0.0.22) - 2024-06-28

[e82d205](https://github.com/circuitscript/circuitscript-ts/commit/e82d205d30ef1255f1ecf9cc117a492a6c861860) generate types

## [v0.0.21](https://github.com/circuitscript/circuitscript-ts/compare/v0.0.20...v0.0.21) - 2024-06-27

[1c9ffcf](https://github.com/circuitscript/circuitscript-ts/commit/1c9ffcfeffa66fdd85f8c74a65bc08322b443807) fixed handling of unary operator before parentheses
-  updated test

## [v0.0.20](https://github.com/circuitscript/circuitscript-ts/compare/v0.0.19...v0.0.20) - 2024-06-07

[db9f734](https://github.com/circuitscript/circuitscript-ts/commit/db9f7342ea172c15754494653d0b91d554d38f5b) updated arduino example with joins, parallels, branches and points

[003da66](https://github.com/circuitscript/circuitscript-ts/commit/003da66b97498f26ff477d4adcde74ebe0e06f20) added parsing of different consecutive block types
-  added test

## [v0.0.19](https://github.com/circuitscript/circuitscript-ts/compare/v0.0.18...v0.0.19) - 2024-06-02

[1104420](https://github.com/circuitscript/circuitscript-ts/commit/11044206d26f9872c252099a40394e8d0a2afe18) added `point` blocks
-  added tests for `point` blocks

[512cf7e](https://github.com/circuitscript/circuitscript-ts/commit/512cf7e27f0d9de3bb86fc1f022e46f58129f42b) refactor branch related to blocks

[6bbe52c](https://github.com/circuitscript/circuitscript-ts/commit/6bbe52ccde6a6e59dbd038a608cc529c1a31e4f2) updated tests

## [v0.0.18](https://github.com/circuitscript/circuitscript-ts/compare/v0.0.17...v0.0.18) - 2024-05-31

[e01f99f](https://github.com/circuitscript/circuitscript-ts/commit/e01f99f0168a18905a4f57a9fa4330c589fe71f7) added support for join keyword
-  updated tests

[7367952](https://github.com/circuitscript/circuitscript-ts/commit/73679521a6530cfd3e0fd5e042f03473b0f76029) fixed bug in post function calls
-  added test
-  added NO_NET as a global string

[9ce6de4](https://github.com/circuitscript/circuitscript-ts/commit/9ce6de4c530dac34900c6e1c5fa37ff1ade825ee) fixed precision issue that cause small mismatch of junction points

## [v0.0.17](https://github.com/circuitscript/circuitscript-ts/compare/v0.0.16...v0.0.17) - 2024-05-24

[d828f94](https://github.com/circuitscript/circuitscript-ts/commit/d828f94374f42ccc21794dbb36f6706f79445eec) fixed display and position of text
-  hide pin display for marker point in standard lib
-  updated test

## [v0.0.16](https://github.com/circuitscript/circuitscript-ts/compare/v0.0.15...v0.0.16) - 2024-05-20

[8be9f9e](https://github.com/circuitscript/circuitscript-ts/commit/8be9f9e25994b65d6bd116cd73a52daa6c0f150d) updated ci

## [v0.0.15](https://github.com/circuitscript/circuitscript-ts/compare/v0.0.14...v0.0.15) - 2024-05-20

[1fed7f3](https://github.com/circuitscript/circuitscript-ts/commit/1fed7f32f700d88de7f72547c68654cdddfc0cda) backup arduino example

[8726edc](https://github.com/circuitscript/circuitscript-ts/commit/8726edcc6fb28227941d9eabc12a7ee630404bdd) cleaned up symbol drawing, added triangles
-  updated tests

[bd22fbe](https://github.com/circuitscript/circuitscript-ts/commit/bd22fbe1578dbea596bbbcbeb7968da80534e865) updated font

[67bc723](https://github.com/circuitscript/circuitscript-ts/commit/67bc72396e8fbaf3a2eb31bcbc95d778dd2de9c7) added vpin and hpin drawing commands
-  updated tests

[8feef89](https://github.com/circuitscript/circuitscript-ts/commit/8feef89b58b4e788d6539bc473c62bff96cc958b) added labels to indicate pinId and pinName
-  fixed bug of measuring bounds of empty string
-  updated annotater to accept custom types at runtime
-  updated tests

[90f24c1](https://github.com/circuitscript/circuitscript-ts/commit/90f24c1f752fed8c938c2eb59a77f0ed1dfe3dbb) added angle for labels
-  fixed rendering of circles
-  updated applying of text values to labels
-  regenerate test render data

[a6a52c7](https://github.com/circuitscript/circuitscript-ts/commit/a6a52c7b13891fa8f580eca7639733ecbcd9e9ae) fixed ci

[2fbdcf7](https://github.com/circuitscript/circuitscript-ts/commit/2fbdcf720c6b519e7d470787b48c5caf1fd5c2e5) updated ci

[44c4603](https://github.com/circuitscript/circuitscript-ts/commit/44c460300479292242c4215c34d31f8793721127) fixed undefined labels

## [v0.0.14](https://github.com/circuitscript/circuitscript-ts/compare/v0.0.13...v0.0.14) - 2024-05-09

[8fe3d89](https://github.com/circuitscript/circuitscript-ts/commit/8fe3d89847e79bc4bfc99b4bf2b344451ac5cf8b) updated font

[b2e211b](https://github.com/circuitscript/circuitscript-ts/commit/b2e211ba4a9e7fd734648cf9faf74ad640dca7e5) fixed wrong

[02d16e0](https://github.com/circuitscript/circuitscript-ts/commit/02d16e00b402eb8b326af8444a85e8123f6e457c) fixed ci issue

## [v0.0.13](https://github.com/circuitscript/circuitscript-ts/compare/v0.0.12...v0.0.13) - 2024-05-03

[dca8164](https://github.com/circuitscript/circuitscript-ts/commit/dca81645083696f83e61186afbd708990b46b230) updated arduino example
-  renamed file

[d5fedf4](https://github.com/circuitscript/circuitscript-ts/commit/d5fedf4682766c24645d25560b955a3c5bb95972) minor cleanups

[588a98f](https://github.com/circuitscript/circuitscript-ts/commit/588a98f5fbad6857d4f3b0e0cd0485df74f3884f) fixed bug in labels for flipped components
-  added test

## [v0.0.12](https://github.com/circuitscript/circuitscript-ts/compare/v0.0.11...v0.0.12) - 2024-04-28

[146aa58](https://github.com/circuitscript/circuitscript-ts/commit/146aa58b42d43b522ce35d84de39f34f41b1a7b4) fixed version in cli tool
-  updated package.json and README

## [v0.0.11](https://github.com/circuitscript/circuitscript-ts/compare/v0.0.10...v0.0.11) - 2024-04-28

[4d6df9a](https://github.com/circuitscript/circuitscript-ts/commit/4d6df9a2a89e53b82bae9135d5cea86514df335c) fixed import path of fonts
-  added resolve to default lib.cst

## [v0.0.10](https://github.com/circuitscript/circuitscript-ts/compare/v0.0.9...v0.0.10) - 2024-04-28

[1d8f80c](https://github.com/circuitscript/circuitscript-ts/commit/1d8f80c42498fb7116d6cb3d623892053517859d) fixed jest tests and package version bug

[c5f8947](https://github.com/circuitscript/circuitscript-ts/commit/c5f8947bc6ef7aba20e7f42822c56945d5bac4d9) added smoke test for build

## v0.0.9 - 2024-04-27

[119973f](https://github.com/circuitscript/circuitscript-ts/commit/119973f643aa891ffa459922fb37e519da6f6b54) missed out package

[f455715](https://github.com/circuitscript/circuitscript-ts/commit/f455715ca63fc823966ebb44195d81b77f32c70a) initial commit

[8b7a511](https://github.com/circuitscript/circuitscript-ts/commit/8b7a511af4387831fd2eaf96ff798b0246043a78) backup

[5e79c3a](https://github.com/circuitscript/circuitscript-ts/commit/5e79c3acc4a11a7126aac336579dd66b6e9564ce) minor cleanup to grammar

[9c70991](https://github.com/circuitscript/circuitscript-ts/commit/9c7099163c6df30f554c46bfee55e380716552ab) added basic support for frames and text

[3545ec5](https://github.com/circuitscript/circuitscript-ts/commit/3545ec567363a82d262139a7be5418c76df1e9a1) fixed bug in handling of negative numeric values

[012617d](https://github.com/circuitscript/circuitscript-ts/commit/012617d60bfd5e5cea4ae08af4315c546bea048c) update grammar to fix math operations
-  added double dot operator

[43f174e](https://github.com/circuitscript/circuitscript-ts/commit/43f174e14051dc8b16b19a31d9579d6ea84438ef) added some binary and unary operators

[332bb9a](https://github.com/circuitscript/circuitscript-ts/commit/332bb9a7a9d3d204eaedce06fdf6ed0ceb8a14cf) backup

[bb640e7](https://github.com/circuitscript/circuitscript-ts/commit/bb640e75ea5a893f5492ab3ac7c49e4ab512b5e8) added net namespace command into grammar
-  split off instance namespace and net namespace

[4b02466](https://github.com/circuitscript/circuitscript-ts/commit/4b0246690f5ea22bdc480fef943b3ab0c9283ead) changed indent parsing to use adapted python 3 lexer from antlr repo
-  updated import to return errors

[a1a7723](https://github.com/circuitscript/circuitscript-ts/commit/a1a7723cfdec8d3d94a2de4628ec44169bf9a7a1) clean up grammar

[628f7a2](https://github.com/circuitscript/circuitscript-ts/commit/628f7a2c363a2a68fcc123e914fe32955760862c) fixed bug with negative unary operator
-  fixed order of value_expr in data_expr

[9c03c90](https://github.com/circuitscript/circuitscript-ts/commit/9c03c9051c0c46aafcc031b0c93e22e9258c8c00) added point keyword

[3849ce6](https://github.com/circuitscript/circuitscript-ts/commit/3849ce64857fdd732c20dc2787b1794f19778712) fixed bug in assignment in at/to/add commands

[9c9690a](https://github.com/circuitscript/circuitscript-ts/commit/9c9690a3891eb718ab5d259e781651bb84727d47) added import keyword
-  added basic support for import

[a9590ab](https://github.com/circuitscript/circuitscript-ts/commit/a9590abde1462ebd06f902809c2bcac17c0c8765) minor cleanups to grammar

[6d22cf8](https://github.com/circuitscript/circuitscript-ts/commit/6d22cf8329ff0c90b79517ff3de51568aac17ad0) simplify signed value grammar

[060080e](https://github.com/circuitscript/circuitscript-ts/commit/060080eb1e5e0acd21dacd1e678424ad22539be2) updated language to include wire command

[6cd3dfa](https://github.com/circuitscript/circuitscript-ts/commit/6cd3dfa7432598a968952518d18f4e109b5b6cd6) added style to language

[6f6f903](https://github.com/circuitscript/circuitscript-ts/commit/6f6f903a26ee9e10ba558e46b6df374885a33ab8) updated wire command

[f90688a](https://github.com/circuitscript/circuitscript-ts/commit/f90688acb32c02a3813163252debf6f235b64144) formatted with prettier

[143adaf](https://github.com/circuitscript/circuitscript-ts/commit/143adafb539a3b10ef72eccd0496694ef34b7132) backup examples

[78b1a4c](https://github.com/circuitscript/circuitscript-ts/commit/78b1a4cac9a1e59708694448799d445ad6c11905) cleanup examples

[2b48928](https://github.com/circuitscript/circuitscript-ts/commit/2b489285c4180e703f7bdaf74317b81f57bddda8) backup

[27098eb](https://github.com/circuitscript/circuitscript-ts/commit/27098eb4bf9e16b703eda10717715ae462d1e024) removed elk based code

[41c5653](https://github.com/circuitscript/circuitscript-ts/commit/41c565300caa6a0351baf1cb254086d96fa10a45) added direction modifiers for at and to commands

[bfb4bc3](https://github.com/circuitscript/circuitscript-ts/commit/bfb4bc3ecc6561a0e3dc7fc1c0e009759d5604f2) added add direction into grammar
-  updated execute to set orientation and layout to calculate angle

[551fea9](https://github.com/circuitscript/circuitscript-ts/commit/551fea9478d46d0d30407ea286300e8fb4caa933) minor refactor to tests
-  added tests for net namespace syntax
-  backup example

[046a8a5](https://github.com/circuitscript/circuitscript-ts/commit/046a8a5c5b38037e5960a7fe6745857e1657cd20) added blank items to grammar

[2eaae58](https://github.com/circuitscript/circuitscript-ts/commit/2eaae58a418c16e7088821a25244d02beccd6cfb) backup examples

[218de8a](https://github.com/circuitscript/circuitscript-ts/commit/218de8a9d95b5e84ca77c1397857447a77406254) added create graphic command and sub expressions
-  allow drawing of graphics to be handled within circuitscript

[81f9de7](https://github.com/circuitscript/circuitscript-ts/commit/81f9de76325cdbecac4a1fa112e8758b24028732) added handling for default params in function defs

[0399966](https://github.com/circuitscript/circuitscript-ts/commit/0399966b6a3a7670d791e95cc6b643287b46647d) minor cleanup to grammar

[c97a274](https://github.com/circuitscript/circuitscript-ts/commit/c97a274224af152c049afdc6e8556065213fe98a) added support for booleans
-  basic implementation for set property

[06f7a32](https://github.com/circuitscript/circuitscript-ts/commit/06f7a32d32868893600f048725694ee1617be1e8) minor refactor for layout code into layout engine
-  added logger to layout engine
-  added error handling to main.ts

[c3fd0d9](https://github.com/circuitscript/circuitscript-ts/commit/c3fd0d91623e4aa425c304e8d80ec1e9de497102) first working basic version

[32e8f57](https://github.com/circuitscript/circuitscript-ts/commit/32e8f57d8dfa24ed3939d08df440a14568f0abf7) added EOF to grammar

[1f3aa13](https://github.com/circuitscript/circuitscript-ts/commit/1f3aa130eee8b739e6584c86c2881b1e81232dd0) moved out geometry code to separate file/interface
-  ported symbols to use geometry code

[4bd0a77](https://github.com/circuitscript/circuitscript-ts/commit/4bd0a77df3f6bdbe2ec52be78691b36540986233) updated language to select pin when adding components

[896ca82](https://github.com/circuitscript/circuitscript-ts/commit/896ca8241e7dac8e0ffea6da49a5034b54355e55) backup arduino schematic 1

[452ad37](https://github.com/circuitscript/circuitscript-ts/commit/452ad37355ca843e6a1228fb8648e713537c2ec8) added test for pre ELK output

[c8caafc](https://github.com/circuitscript/circuitscript-ts/commit/c8caafc3ad21b8db97553336e532264edb52c43b) updated grammar for appending net namespace

[7121c36](https://github.com/circuitscript/circuitscript-ts/commit/7121c36b64241bd06ec89bdb81e10b4deb9dae72) initial example with custom render and layout

[4b1d3d8](https://github.com/circuitscript/circuitscript-ts/commit/4b1d3d8155a1ecd585b47f85330124ab6992daea) updated language to allow auto length wires

[a91b74a](https://github.com/circuitscript/circuitscript-ts/commit/a91b74a3c9cefd4a77ee24c1cfb17ccb640451b7) remove deleted files

[2bafeb8](https://github.com/circuitscript/circuitscript-ts/commit/2bafeb8093f9a6be54550d6f2c4b280d10d4aade) parse decimal values

[bb26227](https://github.com/circuitscript/circuitscript-ts/commit/bb2622753a332739e750c6013714666fbaae1b08) updated example with frames

[7b8dfff](https://github.com/circuitscript/circuitscript-ts/commit/7b8dfff729aa3c8a68bf9520fd1b67211872b606) initial implementation of nested frames

[9ff8a9f](https://github.com/circuitscript/circuitscript-ts/commit/9ff8a9f5c3766a1db3e9a4336414874d93172965) initial version of graph based layout

[25ff025](https://github.com/circuitscript/circuitscript-ts/commit/25ff02531908f591729f6aa49779e1b1eca7ba01) changed wire command handling
-  added drawing of custom symbols

[7d9fa5b](https://github.com/circuitscript/circuitscript-ts/commit/7d9fa5bd6cf120ce008d5469e5bc3323311dad2a) added decimal support into grammar

[b88db2e](https://github.com/circuitscript/circuitscript-ts/commit/b88db2e29901e9cd319d50d0515fc350a2f47d7a) initial CI script
-  fixes for node cli app

[af4f36f](https://github.com/circuitscript/circuitscript-ts/commit/af4f36fe029d699e63e4ba759ed4aadd9e4f136c) added auto keyword for parsing wires

[d5ef9b7](https://github.com/circuitscript/circuitscript-ts/commit/d5ef9b7b48fcc0f534ceaddbdcbdd66943a16136) backup examples

[f3cef94](https://github.com/circuitscript/circuitscript-ts/commit/f3cef9452010115f4aede93a04998a94cf856194) initial working version of graph layout

[f362385](https://github.com/circuitscript/circuitscript-ts/commit/f362385cbfd411d6b77bc3bbed8879b3e3ed67f5) update custom symbol drawing
-  minor color update
-  fixed undefined bbox values

[cab363e](https://github.com/circuitscript/circuitscript-ts/commit/cab363e535d59a8d4c2e6740021d7fc1ef94d00a) backup

[b845e31](https://github.com/circuitscript/circuitscript-ts/commit/b845e31633c4105f122fd83220057e62bcfdc309) backup

[86dbad9](https://github.com/circuitscript/circuitscript-ts/commit/86dbad92afeb5949d0c3feedf341993c23dcfa29) added place subgraph strategy 2

[a00d561](https://github.com/circuitscript/circuitscript-ts/commit/a00d561538a45e76cd9ea610d0d411650625f65b) backup examples

[76fb6d2](https://github.com/circuitscript/circuitscript-ts/commit/76fb6d2a697dba368f704c9c7bd2841fbbfe8740) updated wire merging code

[55b9882](https://github.com/circuitscript/circuitscript-ts/commit/55b9882d8722e2587621e4c3d595962f89367b5d) update symbols
-  change port display
-  show net name

[fbfc4c5](https://github.com/circuitscript/circuitscript-ts/commit/fbfc4c5c3393a0f0eb13232ce406ba3da93e8a70) improve typing

[9b3e85a](https://github.com/circuitscript/circuitscript-ts/commit/9b3e85ac5eafb420f8c17c4744bbf4768775e183) clean up examples

[216f28d](https://github.com/circuitscript/circuitscript-ts/commit/216f28d64f75102111062aed37d867b51b61acb4) updated typing and cleanups

[c94c325](https://github.com/circuitscript/circuitscript-ts/commit/c94c3257c74c3307439d6e8ffd6c9904819dff0a) initial integration with elkjs

[26afa3c](https://github.com/circuitscript/circuitscript-ts/commit/26afa3c0c72716143c0f4403b9c177d211728ee2) added junctions
-  added horizontal and vertical alignment for text

[00786de](https://github.com/circuitscript/circuitscript-ts/commit/00786dee62b3e6d0770d338b4d8e767e34b259fb) moved test data into files

[8e8f064](https://github.com/circuitscript/circuitscript-ts/commit/8e8f064df4bbe085eeb04765f39e61e9ca868e10) update code for merging wires
-  added test for merging wires
-  minor cleanups

[1463d9e](https://github.com/circuitscript/circuitscript-ts/commit/1463d9e98a14ed1b0de3dd3e274d5cf7dc5d733d) added net name for To sequence action
-  updated elk layout config

[72e4cda](https://github.com/circuitscript/circuitscript-ts/commit/72e4cdaa2d65df3e3c487439c7c605092bf1ef3d) backup documentation from python repo

[f49354b](https://github.com/circuitscript/circuitscript-ts/commit/f49354b4c82832ace87aa6965397db9813e9b430) fixed cloning bug of display prop

[e3ad9df](https://github.com/circuitscript/circuitscript-ts/commit/e3ad9df652fbbe1af37a29210102c5569ebdecaf) added concept of the sequence to determine the drawing order
-  updated config for layout algorithm

[c9f6948](https://github.com/circuitscript/circuitscript-ts/commit/c9f69480bd11f8ec0b4db9cd3f3e37443019774c) added atom expr to better handle properties of IDs, etc.

[562cd56](https://github.com/circuitscript/circuitscript-ts/commit/562cd562adf525b7c8984c30d0ee7fb414cb473c) added symbol drawing class

[b149a7f](https://github.com/circuitscript/circuitscript-ts/commit/b149a7f4bac200fee79595cb81063240388be402) added layout for subgraphs
-  moved get bounds to layout

[8cce5f9](https://github.com/circuitscript/circuitscript-ts/commit/8cce5f9e49065206680ad0dbb3554985e77b29b2) added example 3

[aa5db37](https://github.com/circuitscript/circuitscript-ts/commit/aa5db3778579fe637f8cfe9628bb500bd6eda9e7) added handling for branches
-  fixed bug when merging nets

[b435da4](https://github.com/circuitscript/circuitscript-ts/commit/b435da4f9c9cfc7451d890264ed876ddfe3b510e) updated example for frames

[3edc4b9](https://github.com/circuitscript/circuitscript-ts/commit/3edc4b9288071dcccee8615240adae968a7bcb47) updated arduino example

[9ec6d84](https://github.com/circuitscript/circuitscript-ts/commit/9ec6d84981dfecfddc49dc9ea921d45665ee5313) moved gnd to be defined as a circuitscript function instead of hardcoded into language
-  updated tests

[19709fc](https://github.com/circuitscript/circuitscript-ts/commit/19709fc90e919a9b655dde3082885e3dfa46fcc4) added code to measure text bbox
-  use text bbox for label sizes
-  added basic symbols for gnd and power

[b66cc30](https://github.com/circuitscript/circuitscript-ts/commit/b66cc300314e70e2f0b472d14250aadb46b17031) added display prop to component to determine which graphic to display
-  added symbol factory and basic symbols

[a907d6d](https://github.com/circuitscript/circuitscript-ts/commit/a907d6df9a6f0fe44bb0fc3faf93643717f09d19) removed DenterHelper

[20a742e](https://github.com/circuitscript/circuitscript-ts/commit/20a742eff6664ff2cd2342a54287fcdaa3d69cff) initial version of denter helper

[ee9cd2e](https://github.com/circuitscript/circuitscript-ts/commit/ee9cd2e4757729bab20e948c79762fe1f0a8909c) updated tests

[eabff3b](https://github.com/circuitscript/circuitscript-ts/commit/eabff3b4d336b4f61e8054287b015c1f3cead5ee) added tests

[629946a](https://github.com/circuitscript/circuitscript-ts/commit/629946af006a0ebdd32b9cd12ffcb68f8f57fdfc) clean up label structure
-  added labels to res symbol

[ff7a6ea](https://github.com/circuitscript/circuitscript-ts/commit/ff7a6ea1904857c0700badc457c344a4354b99d0) cleaned up test

[4912a93](https://github.com/circuitscript/circuitscript-ts/commit/4912a93f5c7eb4ab482ebc3ff2889c48ab680381) changed layout algo
-  added floating concept to render items

[907a872](https://github.com/circuitscript/circuitscript-ts/commit/907a8721e64da47d04f89531de2161936d8b0922) updated package name
-  updated cli options, removed font

[3892b44](https://github.com/circuitscript/circuitscript-ts/commit/3892b442ceaf8d22ad3c93290fe495535eeffe0a) added arrange property when create component
-  added ports to components

[6fce2aa](https://github.com/circuitscript/circuitscript-ts/commit/6fce2aa42060ae1b9ec1fcdc683c3a0123bd17dd) added handling for path drawing command
-  added drawing commands to set line width, color and fill

[b90853c](https://github.com/circuitscript/circuitscript-ts/commit/b90853cdafd09c9fda2c8b78990816b3ae1f68be) updated placement and render of frames

[aab7ff7](https://github.com/circuitscript/circuitscript-ts/commit/aab7ff7e38a714885d244fe90682dccd65f8005e) minor refactor to layout

[f6c82fc](https://github.com/circuitscript/circuitscript-ts/commit/f6c82fc0e532793b7b179413266989554827bbd8) added support for labels

[ce485e2](https://github.com/circuitscript/circuitscript-ts/commit/ce485e202637ccebd3a9f3e791d65d575bfc6859) backup config for jest and typescript compile

[6595698](https://github.com/circuitscript/circuitscript-ts/commit/6595698fd60f2fee26e82a86d591b41cdfe96c04) fixed test for CI

[0a8eda0](https://github.com/circuitscript/circuitscript-ts/commit/0a8eda0fbbbe928740be4d02846ff8b501422073) moved annotations into visitor from layout2

[3e5d57e](https://github.com/circuitscript/circuitscript-ts/commit/3e5d57e2b0f903c62c1b754ef5af111a7f9f1a54) changed render position to be relative instead of absolute

[a314e4f](https://github.com/circuitscript/circuitscript-ts/commit/a314e4f69da1859d60f1fe84e1690ebbcc38b694) cleaned up symbol label

[264f2c7](https://github.com/circuitscript/circuitscript-ts/commit/264f2c73d7bbf8751062e5a1ea04741fca0f64d1) added grid
-  minor cleanups

[47c816c](https://github.com/circuitscript/circuitscript-ts/commit/47c816cba6a93261281124217ba5c719ee52d6f1) reduce calls to symbol redrawing
-  added cache for measure text to speed up layout

[18b8059](https://github.com/circuitscript/circuitscript-ts/commit/18b805941e1612a1176ceb7a74cc063e2b3cc6a5) added export for kicad
-  added base name for nets

[d87536f](https://github.com/circuitscript/circuitscript-ts/commit/d87536f1750c31447730c3a4178a79c348272008) changed name and namespace for initial context
-  update tests

[a33e557](https://github.com/circuitscript/circuitscript-ts/commit/a33e5575490452745ee37c712e50ecb90ea72b8f) renamed subgraph frames to element frames
-  rename frame properties to parameters
-  add text object if frame has title

[a7f6cb0](https://github.com/circuitscript/circuitscript-ts/commit/a7f6cb00efa811e88efdaeba26f1a002539a94d2) fixed bug in calculating label bounds

[600e422](https://github.com/circuitscript/circuitscript-ts/commit/600e422c83752516d7a538eaff637f746c0b5f01) fixed bug where equal reversed segments are not matched
-  updated tests

[d4f9825](https://github.com/circuitscript/circuitscript-ts/commit/d4f9825e805e99c973d9736ebee66e5df2d11dac) minor cleanup and logging

[bfcd75f](https://github.com/circuitscript/circuitscript-ts/commit/bfcd75fc74dab4722e1cb21e3df9bae32db02bf3) any reference to net components will link to a "copy" of it

[200a93e](https://github.com/circuitscript/circuitscript-ts/commit/200a93e1abd460245d45122b6e7fd5b39d79847b) added type to components
-  added basic annotation to components
-  updated symbols to have refdes

[0f7a23d](https://github.com/circuitscript/circuitscript-ts/commit/0f7a23daae9aff62f5e42b57d1819d91a8a37643) changed power function to supply
-  updated tests
-  backup

[9c58724](https://github.com/circuitscript/circuitscript-ts/commit/9c587248d1e26d4fbbd9f848ed1111a7f66cd7ab) added proper bold font support

[2d79889](https://github.com/circuitscript/circuitscript-ts/commit/2d79889fdd8b9ae3b2900f9ef838f19bae072403) backup example

[965db6f](https://github.com/circuitscript/circuitscript-ts/commit/965db6fea58b8e7e956f381d3f170c55a4f85b97) added label text for power symbols

[76af079](https://github.com/circuitscript/circuitscript-ts/commit/76af0793f2a40f1823ef3a24c6e32e011cd80934) example with import

[faac62a](https://github.com/circuitscript/circuitscript-ts/commit/faac62af206ab6574dfb78b98d1d645f3c4ccf43) cleanups

[d80efe8](https://github.com/circuitscript/circuitscript-ts/commit/d80efe8f1b18a77c260917fe01159e668f60e564) assign port/pin position when component is created
-  added step to swap direction of arrows
-  rounded precision of text measurements

[0499bc7](https://github.com/circuitscript/circuitscript-ts/commit/0499bc76d68930184de7045be23dede84e033acd) updated handling of atom trailers and assignment
-  create method to generate import handlers

[3ea389f](https://github.com/circuitscript/circuitscript-ts/commit/3ea389f476f57b1fd74c1d29b70a0b36382e4bd1) updated net objects to include namespace
-  added namespace to execution context

[2cbab6d](https://github.com/circuitscript/circuitscript-ts/commit/2cbab6df3c038be979c62b3eb5c3e6778486de79) minor refactor to fix bug in origin node groups

[c28f555](https://github.com/circuitscript/circuitscript-ts/commit/c28f555ff773b94f62832c3046f20cddf7ea6782) fixed branching bug for sequences
-  updated layout direction pre-process for ELK

[0b1a6d9](https://github.com/circuitscript/circuitscript-ts/commit/0b1a6d90183416390f8b11f0a7cd0f71ee7ecbc4) updated at command to clone net components and use as current component
-  added tests

[3c1c279](https://github.com/circuitscript/circuitscript-ts/commit/3c1c27970046779cd02872c35d85f711d46f8a06) cleaned up test

[904ad04](https://github.com/circuitscript/circuitscript-ts/commit/904ad04ea8f291b5b8ca2c74aac93c48aec8fce7) added angle for pins
-  added minor documentation

[1f821ee](https://github.com/circuitscript/circuitscript-ts/commit/1f821ee59b7dc3ed33e780761a9251c20f559d15) updated tests

[3a38e93](https://github.com/circuitscript/circuitscript-ts/commit/3a38e93a0787e2a50332e5e6d852bf5771d2318e) added style to component
-  updated visitor to handle style
-  updated resistor symbol to handle angle rotation

[12c82cf](https://github.com/circuitscript/circuitscript-ts/commit/12c82cfdbcb850350b3193c695c21983308489e9) improved frame layout with padding

[d3829a1](https://github.com/circuitscript/circuitscript-ts/commit/d3829a12a662b6a53722bfbc5e87d4f347c2cd9f) added integration with commander and figlet

[2ef847e](https://github.com/circuitscript/circuitscript-ts/commit/2ef847e1a90ddeef56cb51b24bc6e253bef44c5d) cleaned up how pins are specified

[f2b8ebd](https://github.com/circuitscript/circuitscript-ts/commit/f2b8ebd62d5679dc2b6e80eacc922f00f7081243) clean up setting of render frame parameters
-  added special handling for title frames

[d6a7d5b](https://github.com/circuitscript/circuitscript-ts/commit/d6a7d5be2ee66343652b416adefacc69269e1612) split between handling of polygons and multilines

[a26fab9](https://github.com/circuitscript/circuitscript-ts/commit/a26fab97685ed1c7c779c2ca5cee25ba15b5c558) updated program options

[a01287a](https://github.com/circuitscript/circuitscript-ts/commit/a01287a791b71f8a49939e666c51893c733eeb02) missed out

[6fe9c5e](https://github.com/circuitscript/circuitscript-ts/commit/6fe9c5e6d6217bae2d0105193689cb4a16c2fc72) added test

[1b6d23b](https://github.com/circuitscript/circuitscript-ts/commit/1b6d23bfe4a4431cbe122e9e1263be7f75c91279) helpers for auto refresh

[5494db7](https://github.com/circuitscript/circuitscript-ts/commit/5494db7f0b0a031b97154e2b2525dab38fb97865) typing fixes

[8523945](https://github.com/circuitscript/circuitscript-ts/commit/85239450d31ccb0c7b169be0c891d41f07699f50) adjust canvas size
-  cleanups

[5593179](https://github.com/circuitscript/circuitscript-ts/commit/55931793ddf0ff957cc8c6b23983d175ca2a95f0) removed component and changed all to use class component

[2d59abf](https://github.com/circuitscript/circuitscript-ts/commit/2d59abfdf635c4ae7f849aee5aa90d9a83926091) added support for specifying blanks in arrange prop
-  added support for width prop in custom components
-  fixed bug in getting wire bounds

[a820a56](https://github.com/circuitscript/circuitscript-ts/commit/a820a56788c9e9053721a9bdb1548dfdca584b10) added basic support for drawing arcs
-  updated lib to draw arcs for inductors

[c8977cd](https://github.com/circuitscript/circuitscript-ts/commit/c8977cd8114899d58cb2180cb7bb519664b7c79b) updated tests

[0075a15](https://github.com/circuitscript/circuitscript-ts/commit/0075a159a0b24559ea67d19239b68dbefeaf8b86) minor refactor

[c90dbbd](https://github.com/circuitscript/circuitscript-ts/commit/c90dbbdfd27b66f1abbe010831cd50920ff0a86a) added option to generate kicad output
-  moved server utils script into src
-  updated test output

[7ad4b78](https://github.com/circuitscript/circuitscript-ts/commit/7ad4b78fab55ffd2cf7b1850d0b3ffc0b61e8a26) minor cleanups
-  link nets

[671680e](https://github.com/circuitscript/circuitscript-ts/commit/671680efc890ba6c7cabfba777862d227013bd26) fixed bug in merging scope
-  clean up types

[5757081](https://github.com/circuitscript/circuitscript-ts/commit/5757081fb0fe7a7cfa5fc926b4e9ef6b9b589dce) added test for component annotation

[2031533](https://github.com/circuitscript/circuitscript-ts/commit/2031533c37f7229d3152c15b25daaaf730622ea5) backup

[29f2f91](https://github.com/circuitscript/circuitscript-ts/commit/29f2f91f13678bf185d2b8f6d5ed90cd61c3f15c) added auto_ mode for anti-clockwise wire drawing to target
-  changed auto mode to plot either an L or inverted L

[480b0e3](https://github.com/circuitscript/circuitscript-ts/commit/480b0e3ad9322a5b2bc74692297e17149961f505) updated layout of subgraphs

[fcb8573](https://github.com/circuitscript/circuitscript-ts/commit/fcb8573894bcd2c2f6b87c4ca4dccaf304bbc01e) added wire jump sequence action

[0a39922](https://github.com/circuitscript/circuitscript-ts/commit/0a3992249d3f2a7db5f8e4feafe0871f86f7d4f6) updated visitor to include at blocks

[c9cb52c](https://github.com/circuitscript/circuitscript-ts/commit/c9cb52c34ef4e47c18a3de6bcef5d90428d43e5d) fix wrong map usage
-  added dump methods

[be0924a](https://github.com/circuitscript/circuitscript-ts/commit/be0924a498e3ac7eb100b7e61d716b39e7e89dc6) added namespace check to match local names to global/upper cscopes

[e91ac89](https://github.com/circuitscript/circuitscript-ts/commit/e91ac8910d2455df2b85b48e7771c259e7015ef6) swapped pin start and end points
-  updated common lib

[dde5544](https://github.com/circuitscript/circuitscript-ts/commit/dde55448c37c555ae39689481c9300607d2c44b4) added simple math tests

[27c3f77](https://github.com/circuitscript/circuitscript-ts/commit/27c3f775d2e24bfb78837ddc0f31e226a1476533) add handling for 'place' property
-  add rendering of 'x' for not placed component
-  added print function

[d3002f9](https://github.com/circuitscript/circuitscript-ts/commit/d3002f93c97e8c85addcace80b33838ca6a153b8) changed type from junction to point
-  minor cleanups on strings

[3400e82](https://github.com/circuitscript/circuitscript-ts/commit/3400e825ccb03743088de377fd6e4e4a7e07377d) added test for component in function param

[dcde148](https://github.com/circuitscript/circuitscript-ts/commit/dcde148f288d31a5cce1477ef2af11f1f4e57475) minor cleanups, version bump

[4d2bd06](https://github.com/circuitscript/circuitscript-ts/commit/4d2bd068841574d0891baeba2f4cb02372ee8c1e) added test for instance param assignment

[ecf8a7b](https://github.com/circuitscript/circuitscript-ts/commit/ecf8a7b1d970789b0b549c94fe0daa29571d5c2a) fixed ts-jest config
-  backup packages

[e99a5c1](https://github.com/circuitscript/circuitscript-ts/commit/e99a5c162c382955d511d21b440b8832a183efed) backup examples

[e672a70](https://github.com/circuitscript/circuitscript-ts/commit/e672a703a1d1ba02acb7ae9a300c851d9a4eb02a) added test for specified refdes

[8a18d9c](https://github.com/circuitscript/circuitscript-ts/commit/8a18d9cfa0a5f3c1ee896aae29eaea51d445c876) added symbols for diode and LED

[087c89b](https://github.com/circuitscript/circuitscript-ts/commit/087c89b9dd904a107daa51f471875e207f12415f) fix bug for auto wires
-  added debug rects

[8f43ef5](https://github.com/circuitscript/circuitscript-ts/commit/8f43ef5a6d18aa9f155f412b2dbe2fac13d905ae) update antlr file for updated denter helper

[bc7955d](https://github.com/circuitscript/circuitscript-ts/commit/bc7955dcff078cd7e5e22fc93f96e3bc9b228815) use refdes for annotation if set

[e234152](https://github.com/circuitscript/circuitscript-ts/commit/e2341527c9115de97ee6b7de531e4e0dcf2a22eb) use manual equality instead of lodash, much faster performance

[e412dad](https://github.com/circuitscript/circuitscript-ts/commit/e412dadc81d8af12ea1c394d349e52801b596f06) updated to component command to be similar to at command
-  fixed tests

[71c7a20](https://github.com/circuitscript/circuitscript-ts/commit/71c7a2045606c9762daf9c25129c52f2540ec3bb) added integration with logger

[c075fc3](https://github.com/circuitscript/circuitscript-ts/commit/c075fc3b65ea434a4840a0edd6cbb25c11fbfc5e) minor cleanup to fix tests

[fd1fdc0](https://github.com/circuitscript/circuitscript-ts/commit/fd1fdc0892cd89f76105c2b8fc705895160681d7) fixed missing net resolver in base executor context
-  added test

[40d06c5](https://github.com/circuitscript/circuitscript-ts/commit/40d06c51e4b35bb23df7645939d41a7e7c4835c1) added error parsing

[91a72eb](https://github.com/circuitscript/circuitscript-ts/commit/91a72ebb23f96db5c4cee4f7039dcab2e06f9bdb) fixed bug when symbol custom angle is not applied
-  added text handling for 180 deg rotation

[3791d04](https://github.com/circuitscript/circuitscript-ts/commit/3791d04b3894bcf40e8b23c087927ef9ca5c5571) update tests

[5357e8b](https://github.com/circuitscript/circuitscript-ts/commit/5357e8b3903fbd04532ca04dc2975484ab837429) added test for render

[c6cf328](https://github.com/circuitscript/circuitscript-ts/commit/c6cf328c06d513daa9f27de23e039c1b83714ca8) updated example with latest grammar

[bc1ae04](https://github.com/circuitscript/circuitscript-ts/commit/bc1ae04fec776d861b72adeef0cb039fc60ef5d9) improve error handling

[280f858](https://github.com/circuitscript/circuitscript-ts/commit/280f858a09776273f8547828690ac8828adb1a18) added method to remove net
-  remove child scope gnd after merging gnds
-  added error message for wire if no value is provided for direction

[bfb2f47](https://github.com/circuitscript/circuitscript-ts/commit/bfb2f47d7a34b94156bc5b165c616905ac03f5a3) fixed bug in inner frame positioning

[9c4d9a3](https://github.com/circuitscript/circuitscript-ts/commit/9c4d9a34a0316fee761ee113a98633a83146ad03) remove redundant code

[5199beb](https://github.com/circuitscript/circuitscript-ts/commit/5199beb5ba0a047ba5ad5e484307b1a85c7a749c) added resolve net function to find global/upper level nets

[3eef7d5](https://github.com/circuitscript/circuitscript-ts/commit/3eef7d5fc7a0ff43828980fe1e165a3f6560bad5) handle parsing of blank

[a17c18d](https://github.com/circuitscript/circuitscript-ts/commit/a17c18db392abbb4dff5baf1bc9a19636324f6b3) added clone method

[db07b60](https://github.com/circuitscript/circuitscript-ts/commit/db07b60ee4d95389a1b709f2bc25209cfb458ac1) updated tests for double dot param

[caa500c](https://github.com/circuitscript/circuitscript-ts/commit/caa500c4aba8eb7492377c4b3657bdced183e6ed) backup example

[e3055b6](https://github.com/circuitscript/circuitscript-ts/commit/e3055b66b882d472d9ee620118481861cfba5338) moved out file writing from render2
-  remove use of Inter font for now

[1d200de](https://github.com/circuitscript/circuitscript-ts/commit/1d200dea0a38bed4a24158216b1f7587cb171155) initial strategy handling component placed at multiple points
-  minor update to main cli program

[a59e337](https://github.com/circuitscript/circuitscript-ts/commit/a59e337f2e19b130071c1d515667f71dcb25c180) added simple stop watch

[8831e91](https://github.com/circuitscript/circuitscript-ts/commit/8831e917f372c96bcac82e31d3d9761be90eca9a) parse pin type, pin names and alt pin names

[7a06e9e](https://github.com/circuitscript/circuitscript-ts/commit/7a06e9e37fab2d9482a9f97936b65a0aea65e1d6) missed out

[517461a](https://github.com/circuitscript/circuitscript-ts/commit/517461a0d44ff62de590e470c6d3791e9847800f) type fixes

[7113f3c](https://github.com/circuitscript/circuitscript-ts/commit/7113f3c587aa99a99be46f41a84915904362bbcd) updated lib to include drawing commands

[5dfa691](https://github.com/circuitscript/circuitscript-ts/commit/5dfa6916effc3f211a7ff375c368509168664fff) updated method to collect subgraph frames

[12093c1](https://github.com/circuitscript/circuitscript-ts/commit/12093c1f7977163a7bf990dfb321ab181fb3b183) fixed bug in merging child scope root in sequence actions

[8fd708c](https://github.com/circuitscript/circuitscript-ts/commit/8fd708c605df6550d5b885d8df3d09f6ab21ffd9) added test for drawing functions

[f021939](https://github.com/circuitscript/circuitscript-ts/commit/f021939278556dc57fc2b33b8dacbf43c0b53497) updated example

[f16b102](https://github.com/circuitscript/circuitscript-ts/commit/f16b102ec8ba29c7a6ce4fc477db289400fc01d7) added test for double dot syntax

[2bc1014](https://github.com/circuitscript/circuitscript-ts/commit/2bc10148854b34e5a189f7ed8436905f2a6d6579) minor cleanups

[bd2280b](https://github.com/circuitscript/circuitscript-ts/commit/bd2280bb74bf3689f6a52d9d16e2b1ff0994ffea) backup common lib

[ceadee4](https://github.com/circuitscript/circuitscript-ts/commit/ceadee4feb41448529f1aa493367cbaead713596) added test for indent

[4f5a744](https://github.com/circuitscript/circuitscript-ts/commit/4f5a744030f17d3f2b911d7a6426537df1b40f02) backup

[254aaba](https://github.com/circuitscript/circuitscript-ts/commit/254aaba6ac48ace80a901a848ef3e26df44e7b8d) updated tests

[7dcfac4](https://github.com/circuitscript/circuitscript-ts/commit/7dcfac4fa8fd37be239e5f59014680b26306273a) updated base lib

[eff37d5](https://github.com/circuitscript/circuitscript-ts/commit/eff37d57f64a313061d05027161eae8929fcc3d8) updated tests

[8dc3c56](https://github.com/circuitscript/circuitscript-ts/commit/8dc3c569d40e6dbc7877bcc18cb67fadc8bb38d0) separate time measurement for lexer and parser

[2c595b3](https://github.com/circuitscript/circuitscript-ts/commit/2c595b36ef60419cfee1406ae2bf1b77f664a3cc) added back intersection count parsing to geometry

[3c0c151](https://github.com/circuitscript/circuitscript-ts/commit/3c0c15158c3074b9e9b1aff6a5fb1b1eb3094a2f) add nets when component is a function param

[7220e58](https://github.com/circuitscript/circuitscript-ts/commit/7220e589d4b1a8f730255758dd42ae8a7535cf55) added script to regenerate test data

[9a14073](https://github.com/circuitscript/circuitscript-ts/commit/9a140734216e942ac5759da2dafb5037703e8b6a) added new components to common lib

[27cdba2](https://github.com/circuitscript/circuitscript-ts/commit/27cdba20808af90219dc9cd89770080f1a1eb39d) backup

[eb6aaa5](https://github.com/circuitscript/circuitscript-ts/commit/eb6aaa5d62376de1e58a77dc02babd69dcb8dd8d) updated components to have type prop

[1d8b831](https://github.com/circuitscript/circuitscript-ts/commit/1d8b831db861329262400dc8d7d0891ae5fcbd74) removed unused

[13b9ef8](https://github.com/circuitscript/circuitscript-ts/commit/13b9ef8d3bc918a867a31579acc57cc6f51c0ad2) updated tests

[b9fe718](https://github.com/circuitscript/circuitscript-ts/commit/b9fe7187496c66889fe5ca5a72153568ea375162) fixed bug in merging of gnd in child scope and parent scope
-  fixed bug when finding functions in upper context

[8edb3fa](https://github.com/circuitscript/circuitscript-ts/commit/8edb3fa0c35fba6c0346050f8c59efd79fe95ea5) cleanup

[b92c67f](https://github.com/circuitscript/circuitscript-ts/commit/b92c67fe5653110d7b6aa00cafbe9c67acc9bcc1) added license

[ed6b92d](https://github.com/circuitscript/circuitscript-ts/commit/ed6b92d1b28c820983ace782f404095b7a0692bd) add

[40b02b9](https://github.com/circuitscript/circuitscript-ts/commit/40b02b94f294c9b02ff710a20f6d1583f2eb3963) place component even if subgraph only has a single node

[78e85fe](https://github.com/circuitscript/circuitscript-ts/commit/78e85fec7c1bb03dbc9fefd9e6a0f75dddb71173) backup

[e78a8e9](https://github.com/circuitscript/circuitscript-ts/commit/e78a8e99a02fbb51aa92f4e548499565cef9e068) removed elkjs

[3d51dce](https://github.com/circuitscript/circuitscript-ts/commit/3d51dce86096489cabed832a9a9e5c0722bbece0) changed background to dotted grid

[ee9c5b8](https://github.com/circuitscript/circuitscript-ts/commit/ee9c5b81a6c2debe7cde1b7bbc942745d4f40f64) backup

[97b68a6](https://github.com/circuitscript/circuitscript-ts/commit/97b68a61aab99d08beb092b5bdc7a0326c378c64) removed old addPin method
-  renamed addPin2 to addPin
-  fixed bug in custom symbol pin direction

[b9e1b1b](https://github.com/circuitscript/circuitscript-ts/commit/b9e1b1b1639cd70c70ce5979b27951ad33144fcb) backup examples

[1b14151](https://github.com/circuitscript/circuitscript-ts/commit/1b14151fd79793929e9d97d95a310937420fd7af) added blank junction symbol

[497de0e](https://github.com/circuitscript/circuitscript-ts/commit/497de0e6fd5a6cf0f919460ccce8c7aca90594e2) changed net name used for kicad output

[1b3116e](https://github.com/circuitscript/circuitscript-ts/commit/1b3116e79ab9529487400850cbe9080120786864) allow frames in functions

[0a92cc8](https://github.com/circuitscript/circuitscript-ts/commit/0a92cc85daa28d3f3fe2b45d8a94864c2f71adba) added pin id to render

[26f205b](https://github.com/circuitscript/circuitscript-ts/commit/26f205b8ca2286aa303207cbe0329e900c7e81e3) added enum for sequence actions

[a2bdc35](https://github.com/circuitscript/circuitscript-ts/commit/a2bdc35a346b3ac0aecc658a3ec7178500a450e4) added layout warnings
-  added scale for render

[f1df503](https://github.com/circuitscript/circuitscript-ts/commit/f1df5030c733815477068dee650899df526b409d) renamed file

[e719a09](https://github.com/circuitscript/circuitscript-ts/commit/e719a09c39867e0f312eaee5791fc07380a1e1b1) backup packages

[adbfe5a](https://github.com/circuitscript/circuitscript-ts/commit/adbfe5ab89d89e07bf7beca95457827139d18582) backup packages
-  added source maps for typescript

[16d2c7d](https://github.com/circuitscript/circuitscript-ts/commit/16d2c7d5f60bbd56c6da1c51dc01e2c589533611) backup

[c203c24](https://github.com/circuitscript/circuitscript-ts/commit/c203c243b28102d47da2fa4176306a071a2d735d) added power function

[e0d8b23](https://github.com/circuitscript/circuitscript-ts/commit/e0d8b2340dea21d12b86781ec459adbab618be38) fixed bug if no net is defined yet for current component and pin

[8a7dfc3](https://github.com/circuitscript/circuitscript-ts/commit/8a7dfc37c91955bf03604b67923035c6e8f650d7) added condition for creating new symbols
-  removed log messages

[660cb7d](https://github.com/circuitscript/circuitscript-ts/commit/660cb7de9114b59ec94385d3e9e1bf864188f27c) update callback for denter helper

[050658d](https://github.com/circuitscript/circuitscript-ts/commit/050658db099ee0205054946808032b083444b39a) update test data

[b4a3fa7](https://github.com/circuitscript/circuitscript-ts/commit/b4a3fa753c1330bb3ce7aa416921ebb5f1ab851a) update test

[038f85b](https://github.com/circuitscript/circuitscript-ts/commit/038f85b057f14bc3dd2d62420a6e3a80cb09ccc6) updated tests for dotted grid

[40ecd99](https://github.com/circuitscript/circuitscript-ts/commit/40ecd997e6731c6ebdbadcc9d58fff2cf1f76af3) added math test

[9ed4f49](https://github.com/circuitscript/circuitscript-ts/commit/9ed4f4980795f8fb06ac5f67f6bf9876388785d0) revert back to old version to fix bug

[f2e648f](https://github.com/circuitscript/circuitscript-ts/commit/f2e648fcabe9dc6fb4b6045203b281b9ecefa159) ignore wire points that are empty

[13c4599](https://github.com/circuitscript/circuitscript-ts/commit/13c4599edede6f1ba0846cc69ca4ec8219027aba) clear typescript errors

[b5d6f25](https://github.com/circuitscript/circuitscript-ts/commit/b5d6f2500066d6c23d32f52257015b95f474ea8e) added test for frame

[542e0e9](https://github.com/circuitscript/circuitscript-ts/commit/542e0e95478122715595c1e71c2f8623c0ee7b0a) added body color for symbol custom
-  minor update to label position for cap

[ab6da08](https://github.com/circuitscript/circuitscript-ts/commit/ab6da082ad45e5a3131924d905f4c3be7152fd4d) updated test data

[a16dd77](https://github.com/circuitscript/circuitscript-ts/commit/a16dd77a68cbddb35ddee7406313b1c7b71b3aef) added gap parameter to frame

[4fc52e9](https://github.com/circuitscript/circuitscript-ts/commit/4fc52e9bf2ff776fbfdf12f4ac92964653161bb9) updated res symbol to fit grid

[f16c158](https://github.com/circuitscript/circuitscript-ts/commit/f16c158d81477e80056811836c453bebaa4cc07e) backup

[614be7f](https://github.com/circuitscript/circuitscript-ts/commit/614be7f6b6147c0f8bf3e75c2aa4c2210e7f0100) minor cleanups

[941980e](https://github.com/circuitscript/circuitscript-ts/commit/941980e449ae24aa9af471249199ab4bc4efd738) added check if component not found

[0ad88b7](https://github.com/circuitscript/circuitscript-ts/commit/0ad88b7ad84220dd5e00dbf172f8d9b2fbf05df7) updated common library to set labels as nets

[d7ae622](https://github.com/circuitscript/circuitscript-ts/commit/d7ae622ae0941947e9e3c571e2071454093160d8) changed angle from style to a double dot param

[bb245e0](https://github.com/circuitscript/circuitscript-ts/commit/bb245e087f4cbb36d1cee552df799967ad11cf65) fixed slow lexing

[d4b598a](https://github.com/circuitscript/circuitscript-ts/commit/d4b598a0030efb1ba9199128f898e319a3767ce6) backup

[cd5cac5](https://github.com/circuitscript/circuitscript-ts/commit/cd5cac57802c0b45f4d6f041bf974cde123d19ab)  updated gitignore

[8df17cd](https://github.com/circuitscript/circuitscript-ts/commit/8df17cd6193e9dfaef1bc2b1aab6119ec03ad750) backup

[1cb94a3](https://github.com/circuitscript/circuitscript-ts/commit/1cb94a3252ad2a38a3d1a9fec5e68d9856028aa2) missed out

[013ae07](https://github.com/circuitscript/circuitscript-ts/commit/013ae07869dbab52618ad7a84806b243784c98ea) missed out

[84dab9e](https://github.com/circuitscript/circuitscript-ts/commit/84dab9e2ca29ce1b781c090eb6b85626fa53c891) backup font and sizing script

[07c9f51](https://github.com/circuitscript/circuitscript-ts/commit/07c9f51a33a074826d5f07a0db7b98cadd88f0ba) added warning for floating ndoe

[9bd2fc5](https://github.com/circuitscript/circuitscript-ts/commit/9bd2fc533271841120ff10ba4dd7d5ab7630e7c1) added command

[e210546](https://github.com/circuitscript/circuitscript-ts/commit/e2105462efe5c104adab20fbde57c40b58058cca) missed out

[8a204b8](https://github.com/circuitscript/circuitscript-ts/commit/8a204b8e03a902b77679a91c101be2fd267266f5) minor update to test to silence console logs

[c3a4779](https://github.com/circuitscript/circuitscript-ts/commit/c3a4779c64416399eea0168b53816a6d234aa0a7) renamed files

[82c3faf](https://github.com/circuitscript/circuitscript-ts/commit/82c3faf7d470e3c9b05111dcfa1e4e0a4827bb74) missed out

[e149f5d](https://github.com/circuitscript/circuitscript-ts/commit/e149f5d6c60f542986f2ced6123b555f9ab01643) renamed

[9a2da98](https://github.com/circuitscript/circuitscript-ts/commit/9a2da985788e82c84648e8c4703c8fc55c9a4429) backup font

[e0620b5](https://github.com/circuitscript/circuitscript-ts/commit/e0620b559f441192390ebd9e6241e68ed11316c8) add fonts
