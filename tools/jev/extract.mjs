// Extraction — the deterministic half of every jev tool, on a real parser (oxc-parser, the same
// family as the oxlint `pnpm run check` runs). Jev never locates or counts; this file does. It returns
// plain records with source spans, so a judge sees facts (a test's causes and assertions, a
// unit's kind and dependency keys) instead of a prose blob, and the grep-shaped rules become exact.
//
//   units(src, file)   declared data/resource/operation/tag/extension calls + top-level functions
//   tests(src)         each test("…")/it("…"): title, body, causes, asserts, narrows, awaits
//   imports(src)       [{ source, names }] · exports(src) → exported names
import { parseSync } from "oxc-parser";

const UNIT_KINDS = new Set([
  "data",
  "resource",
  "operation",
  "tag",
  "capsule",
  "extension",
  "family",
]);

const STATIC_KINDS = new Set(["data", "resource", "operation", "tag"]);

const FUNCTION_TYPES = new Set([
  "FunctionDeclaration",
  "FunctionExpression",
  "ArrowFunctionExpression",
]);

/** Parse once; oxc is lenient, so a broken file still yields a program (errors are advisory). */
export function parse(file, src) {
  return parseSync(file, src).program;
}

const text = (src, node) => src.slice(node.start, node.end);
const lineOf = (src, index) => src.slice(0, index).split("\n").length;
const keyName = (p) => p.key?.name ?? p.key?.value;

/** The `{ … }` argument's property named `name`, or undefined. */
function prop(objectNode, name) {
  return objectNode?.type === "ObjectExpression"
    ? objectNode.properties.find((p) => keyName(p) === name)?.value
    : undefined;
}

/** Is this call `data(…)`, `resource(…)`, … — one of the unit builders? */
const isUnitCall = (node) =>
  node?.type === "CallExpression" &&
  node.callee.type === "Identifier" &&
  UNIT_KINDS.has(node.callee.name);

/** A `const x = kind({ … })` declarator as a unit record, or null when it is not one. */
function unitOf(src, declarator, exported) {
  const init = declarator.init;
  if (!isUnitCall(init) || declarator.id.type !== "Identifier") return null;

  const config = init.arguments[0];
  const label = prop(config, "label");
  const depends = prop(config, "depends");
  return {
    kind: init.callee.name,
    name: declarator.id.name,
    line: lineOf(src, declarator.start),
    source: text(src, declarator),
    exported,
    label: label?.type === "Literal" ? label.value : undefined,
    dependsKeys: depends?.type === "ObjectExpression" ? depends.properties.map(keyName) : [],
  };
}

/** Does this function declare a unit, rather than only use one? */
function declaresUnit(node) {
  let found = false;
  walk(node, (n) => {
    if (isUnitCall(n)) found = true;
  });
  return found;
}

/** Function node types: returns or JSX inside one of these belong to the inner function. */
const FN_TYPES = new Set(["ArrowFunctionExpression", "FunctionExpression", "FunctionDeclaration"]);

/** Ranges of nested function bodies under root — the root itself is never one of them. */
function innerBodies(root) {
  const out = [];
  walk(root, (n) => {
    if (n === root) return;
    if (!FN_TYPES.has(n.type)) return;
    if (!n.body || n.body.start === undefined) return;
    out.push([n.body.start, n.body.end]);
  });
  return out;
}

/** Is this offset inside one of the ranges? */
function insideAny(ranges, pos) {
  return ranges.some(([from, to]) => from <= pos && pos <= to);
}

/** Any JSX element or fragment in root outside nested function bodies. */
function rendersOutside(root) {
  const hidden = innerBodies(root);
  let found = false;
  walk(root, (n) => {
    if (found) return;
    if (n.type !== "JSXElement" && n.type !== "JSXFragment") return;
    if (n.start !== undefined && !insideAny(hidden, n.start)) found = true;
  });
  return found;
}

/** Does this function body return JSX — through `if`/`switch`/`try` branches too? An arrow
 *  expression body is its return. Returns inside a nested function do not count, so a helper
 *  holding `const render = () => <p/>` but returning a value stays a helper. */
function returnsJsx(body) {
  if (!body) return false;
  if (body.type !== "BlockStatement") return rendersOutside(body);

  const hidden = innerBodies(body);
  let found = false;
  walk(body, (n) => {
    if (found || n.type !== "ReturnStatement") return;
    if (n.start === undefined || !n.argument) return;
    if (insideAny(hidden, n.start)) return;
    if (rendersOutside(n.argument)) found = true;
  });
  return found;
}

/** A top-level function as a unit record: kind "component" when it returns JSX, else plain
 *  "function". One declarator of `const A = …, B = …` owns only its own span — name, line,
 *  and source — so a judge never reads a sibling. A function that declares units (a wrapper
 *  or builder) is `wrapperOnly`: only judges marked `unitBuilders` ask about it. */
const functionRecord = (src, span, name, exported, kind, wrapperOnly = false) => ({
  kind,
  name,
  line: lineOf(src, span.start),
  source: src.slice(span.start, span.end),
  exported,
  wrapperOnly,
});

/** The functions one declaration holds — { name, body } each. Covers a named `function`,
 *  an anonymous default-exported function (which reads as "default"), and
 *  `const X = (…) => …` / `const X = function …`. */
function isFnInit(init) {
  return init?.type === "ArrowFunctionExpression" || init?.type === "FunctionExpression";
}

/** The function declarators of one `const` — each keeps its own name, body, and span. */
function constFns(decl) {
  return decl.declarations
    .filter((d) => d.id.type === "Identifier" && isFnInit(d.init))
    .map((d) => ({ name: d.id.name, body: d.init.body, span: d }));
}

/** The named `function` or bare arrow one declaration holds, or null. */
function singleFn(decl, node) {
  if (decl?.type === "FunctionDeclaration" && decl.body) {
    return { name: decl.id?.name ?? "default", body: decl.body, span: node };
  }
  if (isFnInit(decl)) return { name: "default", body: decl.body, span: node };
  return null;
}

/** Every function a declaration holds, in order: the named `function` or bare arrow, or each
 *  function declarator of a `const A = …, B = …` (the unit keeps its own const name). */
function fnsOf(decl, node) {
  const single = singleFn(decl, node);
  if (single !== null) return [single];
  if (decl?.type !== "VariableDeclaration") return [];
  return constFns(decl);
}

/** One unit record for a declared function: a component when `.tsx` JSX returns, else a helper. */
function fnRecord(src, exported, tsx, found) {
  const kind = tsx && returnsJsx(found.body) ? "component" : "function";
  return functionRecord(src, found.span, found.name, exported, kind);
}

/** One record for a found function: a `wrapperOnly` function when it declares units (a
 *  wrapper or builder, judged only by `unitBuilders` judges), else a component or helper. */
function recordOf(src, exported, tsx, found) {
  if (declaresUnit(found.body)) {
    return functionRecord(src, found.span, found.name, exported, "function", true);
  }
  return fnRecord(src, exported, tsx, found);
}

/** The unit record for one named `function` declaration, or none. */
function namedRecords(src, node, exported, tsx, decl) {
  const found = fnsOf(decl, node)[0];
  return found ? [recordOf(src, exported, tsx, found)] : [];
}

/** Top-level functions: a component when the body returns JSX (fragments count, nesting in
 *  the returned tree counts), a plain helper otherwise, and a `wrapperOnly` function when it
 *  declares units. Arrow and function-expression consts are units in every file: a default
 *  hidden in `const readId = (v) => …` is judged the same as one in `function readId(v)`. */
function functionOf(src, node, file) {
  const decl =
    node.type === "ExportNamedDeclaration" || node.type === "ExportDefaultDeclaration"
      ? node.declaration
      : node;
  const exported =
    node.type === "ExportNamedDeclaration" || node.type === "ExportDefaultDeclaration";
  const tsx = file.endsWith(".tsx") || file.endsWith(".jsx");
  if (decl?.type === "FunctionDeclaration") return namedRecords(src, node, exported, tsx, decl);
  return fnsOf(decl, node).map((found) => recordOf(src, exported, tsx, found));
}

/** Every declared unit and every top-level function that declares none, in source order. */
export function units(src, file = "a.ts") {
  const out = [];
  const program = parse(file, src);
  for (const node of program.body) {
    const decl = node.type === "ExportNamedDeclaration" ? node.declaration : node;
    const exported = node.type === "ExportNamedDeclaration";
    const declarators = decl?.type === "VariableDeclaration" ? decl.declarations : [];
    out.push(...declarators.map((d) => unitOf(src, d, exported)).filter(Boolean));
    out.push(...functionOf(src, node, file));
  }
  return withUses(src, program, out);
}

const MAX_USES = 6;

/** The plain name a call node calls (`name(…)`), or null. */
const calledName = (node) =>
  node.type === "CallExpression" && node.callee?.type === "Identifier" ? node.callee.name : null;

/** Is this line inside the record's own body. */
const insideOf = (record, line) =>
  line >= record.line && line <= record.line + record.source.split("\n").length - 1;

/** A helper function's `uses`: the lines of this file, outside its own body, that call it,
 *  in source order, at most six. A judge sees what happens to the value it returns (a
 *  `String(id)` that only fills a thrown error's payload is not a default that keeps going). */
function withUses(src, program, records) {
  const lines = src.split("\n");
  const helpers = new Map(records.filter((r) => r.kind === "function").map((r) => [r.name, r]));
  if (helpers.size === 0) return records;
  const found = new Map();
  walk(program, (node) => {
    const helper = helpers.get(calledName(node));
    const line = helper === undefined ? 0 : lineOf(src, node.start);
    if (helper === undefined || insideOf(helper, line)) return;
    found.set(helper.name, (found.get(helper.name) ?? new Set()).add(line));
  });

  return records.map((r) => {
    const at = found.get(r.name);
    if (r.kind !== "function" || at === undefined) return r;
    const texts = [...at].sort((a, b) => a - b).map((line) => lines[line - 1].trim());
    return { ...r, uses: [...new Set(texts)].slice(0, MAX_USES) };
  });
}

/** Names bound by a parameter or a local pattern, including destructuring. */
function bindings(pattern) {
  if (!pattern) return [];
  if (pattern.type === "Identifier") return [pattern.name];

  if (pattern.type === "RestElement" || pattern.type === "AssignmentPattern") {
    return bindings(pattern.argument ?? pattern.left);
  }
  if (pattern.type === "ArrayPattern") return pattern.elements.flatMap(bindings);
  if (pattern.type === "ObjectPattern") {
    return pattern.properties.flatMap((p) => bindings(p.value ?? p.argument));
  }
  return [];
}

/** Identifier references, without property names, type syntax, or names shadowed in callbacks. */
function references(node, shadow = new Set()) {
  const out = new Set();
  // AST node kinds each need their own reference handling.
  // oxlint-disable-next-line complexity -- syntax cases are independent
  function visit(n, hidden) {
    if (!n || typeof n !== "object") return;
    if (Array.isArray(n)) return n.forEach((v) => visit(v, hidden));

    if (n.type === "Identifier") {
      if (!hidden.has(n.name)) out.add(n.name);
      return;
    }
    if (n.type === "ThisExpression") {
      out.add("this");
      return;
    }
    if (n.type?.startsWith("TS") || n.type === "TSTypeAnnotation") return;

    if (FUNCTION_TYPES.has(n.type)) {
      const scoped = new Set([...hidden, ...(n.params ?? []).flatMap(bindings)]);
      if (n.id?.name) scoped.add(n.id.name);
      visit(n.body, scoped);
      return;
    }
    if (n.type === "VariableDeclarator") return visit(n.init, hidden);
    // Writing a counter or cache has no effect on the value built from this initializer.
    if (n.type === "AssignmentExpression" && n.left.type === "MemberExpression") {
      return visit(n.right, hidden);
    }
    if (n.type === "Property") {
      if (n.computed) visit(n.key, hidden);
      visit(n.value, hidden);
      return;
    }
    if (n.type === "MemberExpression") {
      visit(n.object, hidden);
      if (n.computed) visit(n.property, hidden);
      return;
    }
    for (const [key, value] of Object.entries(n)) {
      if (
        !["id", "typeAnnotation", "returnType", "typeParameters", "typeArguments"].includes(key)
      ) {
        visit(value, hidden);
      }
    }
  }
  visit(node, shadow);
  return out;
}

/** All enclosing scopes contribute to one fixed point, including writes and loop bindings. */
function derivedNames(functions, before) {
  const names = new Set(functions.flatMap(({ node: fn }) => (fn.params ?? []).flatMap(bindings)));
  const edges = [];
  // oxlint-disable-next-line complexity -- each binding form has its own source
  function collect(n) {
    if (!n || typeof n !== "object" || n.start >= before) return;
    if (Array.isArray(n)) return n.forEach(collect);

    if (n.type === "FunctionDeclaration") {
      if (n.id) edges.push({ names: bindings(n.id), value: n });
      return;
    }
    if (FUNCTION_TYPES.has(n.type)) return;
    if (n.type === "VariableDeclarator") edges.push({ names: bindings(n.id), value: n.init });
    if (n.type === "ForOfStatement" || n.type === "ForInStatement") {
      const left = n.left.type === "VariableDeclaration" ? n.left.declarations[0]?.id : n.left;
      edges.push({ names: bindings(left), value: n.right });
    }
    if (n.type === "AssignmentExpression" && n.left.type === "Identifier") {
      edges.push({ names: bindings(n.left), value: n.right });
    }
    for (const value of Object.values(n)) if (value && typeof value === "object") collect(value);
  }
  for (const { node: fn } of functions) collect(fn.body);
  let changed;
  do {
    changed = false;
    for (const edge of edges) {
      if (![...references(edge.value)].some((name) => names.has(name))) continue;
      for (const name of edge.names) {
        if (!names.has(name)) {
          names.add(name);
          changed = true;
        }
      }
    }
  } while (changed);

  return names;
}

/** Calls made inside a function that can be declared once, without its parameters. */
// oxlint-disable-next-line complexity -- import and function guards are separate AST cases
export function unitCouldBeModuleLevel(src, file = "a.ts") {
  if (/\.(?:test|spec)\.[cm]?[jt]sx?$|(?:^|\/)(?:test|tests|__tests__)\//.test(file)) return [];

  const program = parse(file, src);
  const coreNames = new Set();
  for (const n of program.body) {
    if (n.type === "ImportDeclaration" && n.source.value === "@tinkered/core") {
      for (const s of n.specifiers) {
        if (s.type === "ImportSpecifier" && STATIC_KINDS.has(s.imported.name)) {
          coreNames.add(s.local.name);
        }
      }
    }
  }
  const out = [];
  // oxlint-disable-next-line complexity -- nested function and call syntax needs separate guards
  function visit(node, functions = [], name, locals = []) {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) return node.forEach((n) => visit(n, functions, name, locals));

    if (node.type === "ExportNamedDeclaration") {
      return visit(node.declaration, functions, name, locals);
    }
    if (node.type === "CatchClause") {
      return visit(node.body, functions, name, [...locals, ...bindings(node.param)]);
    }
    if (
      node.type === "FunctionDeclaration" ||
      node.type === "FunctionExpression" ||
      node.type === "ArrowFunctionExpression"
    ) {
      const owner = node.id?.name ?? name ?? functions.at(-1)?.name ?? "<anonymous>";
      return visit(node.body, [...functions, { node, name: owner }], undefined, locals);
    }
    if (node.type === "VariableDeclarator") {
      visit(node.init, functions, node.id?.name, locals);
      return;
    }
    if (
      node.type === "CallExpression" &&
      functions.length &&
      node.callee.type === "Identifier" &&
      coreNames.has(node.callee.name) &&
      node.arguments[0]?.type === "ObjectExpression"
    ) {
      const config = node.arguments[0];
      const names = derivedNames(functions, node.start);
      for (const local of locals) names.add(local);
      const refs = references(config);
      if (!refs.has("this") && ![...refs].some((ref) => names.has(ref))) {
        out.push({
          kind: node.callee.name,
          line: lineOf(src, node.start),
          functionName: functions.at(-1).name,
        });
      }
    }
    for (const value of Object.values(node)) {
      if (value && typeof value === "object") visit(value, functions, name, locals);
    }
  }
  visit(program);
  return out;
}

/** A named nested function, for labeling historical builders no longer in the current slice. */
export function namedFunction(src, file, name) {
  let match;
  // oxlint-disable-next-line complexity -- nested declarations and arrow bindings differ
  function visit(node) {
    if (!node || typeof node !== "object" || match) return;
    if (Array.isArray(node)) return node.forEach(visit);
    if (node.type === "FunctionDeclaration" && node.id?.name === name) {
      match = functionRecord(src, node, name, false);
    }
    if (
      node.type === "VariableDeclarator" &&
      node.id?.name === name &&
      FUNCTION_TYPES.has(node.init?.type)
    ) {
      match = functionRecord(src, node.init, name, false);
    }
    for (const value of Object.values(node)) if (value && typeof value === "object") visit(value);
  }
  visit(parse(file, src));
  return match;
}

// ---------- tests ----------

/** `expect(subject).matcher(arg)` → { subject, matcher, arg, not } or null. */
/** Strip an `await`; then a `.not` between `expect(…)` and the matcher. */
const unwrapAwait = (e) => (e?.type === "AwaitExpression" ? e.argument : e);

function expectCallOf(memberObject) {
  const not = memberObject.type === "MemberExpression" && memberObject.property.name === "not";
  const inner = not ? memberObject.object : memberObject;
  const isExpect = inner.type === "CallExpression" && inner.callee.name === "expect";
  return isExpect ? { inner, not } : null;
}

function assertOf(src, expr) {
  const call = unwrapAwait(expr);
  if (call?.type !== "CallExpression" || call.callee.type !== "MemberExpression") return null;

  const found = expectCallOf(call.callee.object);
  if (!found) return null;
  const { inner, not } = found;
  return {
    subject: inner.arguments[0] ? text(src, inner.arguments[0]) : "",
    matcher: call.callee.property.name,
    arg: call.arguments[0] ? text(src, call.arguments[0]) : "",
    not,
    line: lineOf(src, call.start),
  };
}

/** `if (cond) throw …` → the condition text, or null. */
function narrowOf(src, stmt) {
  const body =
    stmt.consequent?.type === "BlockStatement" ? stmt.consequent.body[0] : stmt.consequent;
  return stmt.type === "IfStatement" && body?.type === "ThrowStatement"
    ? text(src, stmt.test)
    : null;
}

/** A statement that produces a subject a later assertion reads: `const x = …call…` or `await …call…`. */
const calleeText = (src, e) => (e?.type === "CallExpression" ? text(src, e.callee) : null);

function causeOf(src, stmt) {
  if (stmt.type === "VariableDeclaration") {
    return calleeText(src, unwrapAwait(stmt.declarations[0]?.init));
  }
  if (stmt.type !== "ExpressionStatement") return null;
  const e = unwrapAwait(stmt.expression);
  const isAssert = assertOf(src, e) !== null || e?.callee?.name === "expect";
  return isAssert ? null : calleeText(src, e);
}

/** Walk one test body's statements into the facts a judge reads. */
function factsOf(src, block) {
  const asserts = [];
  const narrows = [];
  const causes = [];
  for (const stmt of block.body) {
    const a = stmt.type === "ExpressionStatement" ? assertOf(src, stmt.expression) : null;
    if (a) asserts.push(a);
    const n = narrowOf(src, stmt);
    if (n) narrows.push(n);
    const c = causeOf(src, stmt);
    if (c) causes.push(c);

    if (stmt.type === "TryStatement") {
      const inner = factsOf(src, stmt.block);
      asserts.push(...inner.asserts);
      causes.push(...inner.causes);
    }
  }
  return { asserts, narrows, causes };
}

/** A title: a string literal, or a template with `${…}` standing for each placeholder. */
function titleOf(node) {
  if (node?.type === "Literal" && typeof node.value === "string") return node.value;
  if (node?.type === "TemplateLiteral") return node.quasis.map((q) => q.value.cooked).join("${…}");
  return null;
}

/** Depth-first over every child node; `visit` sees each object node once. */
function walk(node, visit) {
  if (!node || typeof node !== "object") return;
  if (!Array.isArray(node)) visit(node);
  for (const v of Object.values(node)) if (v && typeof v === "object") walk(v, visit);
}

/** Is this node a `test(…)` / `it(…)` call with a callback? */
const isTestCall = (n) =>
  n.type === "CallExpression" && ["test", "it"].includes(n.callee?.name) && !!n.arguments[1]?.body;

/** Every test call anywhere in the tree (inside `describe`, loops, blocks). */
function testCalls(program) {
  const out = [];
  walk(program, (n) => {
    if (isTestCall(n)) out.push(n);
  });
  return out;
}

/** Every `test("…", fn)` / `it("…", fn)` call: title, body text, line, and the facts inside. */
export function tests(src, file = "a.test.ts") {
  return testCalls(parse(file, src)).flatMap((call) => {
    const title = titleOf(call.arguments[0]);
    const fn = call.arguments[1];
    if (title === null) return [];

    const block = fn.body.type === "BlockStatement" ? fn.body : { body: [] };
    const record = { title, line: lineOf(src, call.start), body: text(src, fn.body) };
    return [{ ...record, ...factsOf(src, block) }];
  });
}

/** Top-level `function` declarations in a test file: name and line count (the helper rule). */
export function helpers(src, file = "a.test.ts") {
  return parse(file, src)
    .body.filter((n) => n.type === "FunctionDeclaration" && n.id)
    .map((n) => ({
      name: n.id.name,
      lines: text(src, n).split("\n").length,
      line: lineOf(src, n.start),
    }));
}

// ---------- docs ----------

/** A declaration's source past this many lines is cut: the judge reads the doc against the
 *  declaration's head, not a long body. */
const MAX_DECLARATION_LINES = 80;

/** Is this parser comment a TSDoc block (`/** … *\/`, not `/***\/`)? */
const isDocComment = (c) => c.type === "Block" && c.value.startsWith("*") && c.value !== "*";

/** A doc's words with the `/**`, `*\/`, and leading `*` gutters taken off. */
function docWords(raw) {
  return raw
    .replace(/^\/\*\*/, "")
    .replace(/\*\/$/, "")
    .split("\n")
    .map((line) => line.replace(/^\s*\*( ?)/, "").trimEnd())
    .join("\n")
    .trim();
}

/** The outermost node starting at each offset: a doc sits on the node that starts right after it. */
function nodesByStart(program) {
  const byStart = new Map();
  walk(program, (n) => {
    if (typeof n.type === "string" && n.type !== "Program" && !byStart.has(n.start)) {
      byStart.set(n.start, n);
    }
  });
  return byStart;
}

/** The function-shaped node a declaration holds, through exports, consts, members, and
 *  function types, or null when it holds no function. */
function fnShapeOf(node) {
  const inner = {
    ExportNamedDeclaration: () => node.declaration,
    ExportDefaultDeclaration: () => node.declaration,
    VariableDeclaration: () => node.declarations[0]?.init,
    MethodDefinition: () => node.value,
    TSAbstractMethodDefinition: () => node.value,
    Property: () => node.value,
    PropertyDefinition: () => node.value,
    TSPropertySignature: () => node.typeAnnotation?.typeAnnotation,
    TSTypeAliasDeclaration: () => node.typeAnnotation,
  }[node?.type];
  if (inner !== undefined) return fnShapeOf(inner());
  return Array.isArray(node?.params) ? node : null;
}

/** The name one parameter binds, or null for a destructured one (its doc name is free). */
function paramName(p) {
  const at = p.type === "TSParameterProperty" ? p.parameter : p;
  const plain =
    at.type === "AssignmentPattern" ? at.left : at.type === "RestElement" ? at.argument : at;
  return plain.type === "Identifier" ? plain.name : null;
}

/** The parameter names a declaration takes: an array of names, `null` when one is
 *  destructured (any `@param` name may stand for it), or `[]` when it is not a function. */
function paramsOf(node) {
  const fn = fnShapeOf(node);
  if (fn === null) return [];
  const names = fn.params.map(paramName);
  return names.includes(null) ? null : names.filter((n) => n !== "this");
}

/** The name a declaration binds, or "" when it binds none. */
function declaredName(node) {
  const at = node.declaration ?? node;
  const named = at.type === "VariableDeclaration" ? at.declarations[0].id : (at.id ?? at.key);
  return named?.name ?? named?.value ?? "";
}

/** A declaration's source, cut at MAX_DECLARATION_LINES. */
function declarationText(src, node) {
  const lines = text(src, node).split("\n");
  if (lines.length <= MAX_DECLARATION_LINES) return lines.join("\n");
  return [...lines.slice(0, MAX_DECLARATION_LINES), "…"].join("\n");
}

/** Every TSDoc block in a file: its lines, its raw text and words, and the declaration it
 *  sits on (name, source, parameter names), or `declaration: null` when code does not start
 *  right after it. */
export function docs(src, file = "a.ts") {
  const { program, comments } = parseSync(file, src);
  const byStart = nodesByStart(program);
  return comments.filter(isDocComment).map((c) => {
    const next = c.end + (src.slice(c.end).match(/^\s*/)?.[0].length ?? 0);
    const node = byStart.get(next);
    const raw = text(src, c);
    return {
      line: lineOf(src, c.start),
      endLine: lineOf(src, c.end),
      start: c.start,
      raw,
      doc: docWords(raw),
      declaration:
        node === undefined
          ? null
          : {
              name: declaredName(node),
              line: lineOf(src, node.start),
              source: declarationText(src, node),
              params: paramsOf(node),
            },
    };
  });
}

/** `import … from "source"` → [{ source, names }]. */
export function imports(src, file = "a.ts") {
  return parse(file, src)
    .body.filter((n) => n.type === "ImportDeclaration")
    .map((n) => ({ source: n.source.value, names: n.specifiers.map((s) => s.local.name) }));
}

/** The names one `export …` statement exports: specifiers, declared variables, a declared function/class. */
function exportedNames(n) {
  const names = n.specifiers.map((s) => s.exported.name ?? s.exported.value);
  const d = n.declaration;
  if (d?.type === "VariableDeclaration") {
    names.push(...d.declarations.map((v) => v.id.name).filter(Boolean));
  } else if (d?.id?.name) names.push(d.id.name);
  return names;
}

/** Every exported name: declarations, `export { a, b }`, and re-exports. */
export function exports(src, file = "a.ts") {
  return parse(file, src)
    .body.filter((n) => n.type === "ExportNamedDeclaration")
    .flatMap(exportedNames);
}
