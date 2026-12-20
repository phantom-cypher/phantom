import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { formatSource } from "../src/formatter.ts";
import { loadLessonCatalog } from "../src/lessons.ts";
import { PhantomError, checkSource, runSource } from "../src/phantom.ts";
import type { CanvasDriver } from "../src/interpreter.ts";

test("bytecode VM parity: arithmetic, functions, closures, loops, when, records, dicts, try/catch, and imports", async () => {
  const program = `
import "math_utils.ph"

fn fib(n: whole) -> whole:
    if n <= 1:
        return n
    return fib(n - 1) + fib(n - 2)

fn make_adder(base: whole) -> fn(whole) -> whole:
    return fn(x: whole) -> whole: base + x

let add5 = make_adder(5)
let s = Student("Ada", 94)
let scores: dict of text to whole = {"math": 95}
scores["code"] = 100

let total = 0
for i in 1 to 6:
    if i is 3:
        continue
    if i is 6:
        break
    total = total + i

let ticks = 0
repeat 4 times:
    ticks = ticks + 1

let caught_msg = ""
try:
    let bad = whole("nope")
    print(bad)
catch err:
    caught_msg = err

let who = ask("Name? ")
print("Hello {who}", fib(8), add5(7), s.name, letter_grade(s.score), scores["code"], total, ticks, len(caught_msg) > 0)
`;

  const treeRes = await runSource(program, {
    engine: "tree",
    baseDir: resolve("examples"),
    stdin: () => "Kai",
    promptWriter: () => {},
  });

  const vmRes = await runSource(program, {
    engine: "vm",
    baseDir: resolve("examples"),
    stdin: () => "Kai",
    promptWriter: () => {},
  });

  assert.deepEqual(vmRes.output, treeRes.output);
  assert.deepEqual(vmRes.output, ["Hello Kai 21 12 Ada A 100 12 4 true"]);
});

test("bytecode VM handles short-circuit logic, break inside try, and runtime errors", async () => {
  const res = await runSource(
    `
let xs: list of whole = []
let ok1 = len(xs) > 0 and xs[0] == 1
let ok2 = len(xs) == 0 or xs[0] == 1

let count = 0
while true:
    try:
        count = count + 1
        if count is 3:
            break
    catch:
        count = 99

print(ok1, ok2, count)
`,
    { engine: "vm" },
  );
  assert.deepEqual(res.output, ["false true 3"]);

  await assert.rejects(
    async () => await runSource(`let x = 1 / 0`, { engine: "vm" }),
    (err: unknown) => err instanceof PhantomError && err.phase === "RuntimeError",
  );
});

test("2D canvas built-ins draw shapes, track keys, and canvas_demo.ph type-checks", async () => {
  const demoSrc = readFileSync(resolve("examples/canvas_demo.ph"), "utf8");
  checkSource(demoSrc);

  const ops: string[] = [];
  const mockCanvas: CanvasDriver = {
    clear: (c) => ops.push(`clear:${c}`),
    rect: (x, y, w, h, c) => ops.push(`rect:${x},${y},${w},${h},${c}`),
    circle: (x, y, r, c) => ops.push(`circle:${x},${y},${r},${c}`),
    line: (x1, y1, x2, y2, c) => ops.push(`line:${x1},${y1},${x2},${y2},${c}`),
    text: (x, y, m, c) => ops.push(`text:${x},${y},${m},${c}`),
    isKeyDown: (k) => k === "ArrowRight",
  };

  const src = `
clear_screen("#000")
draw_rect(10, 20, 30, 40, "#fff")
draw_circle(50, 60, 15, "#0f0")
draw_line(0, 0, 10, 10, "#f00")
draw_text(5, 15, "Hi", "#ff0")
wait(1)
print(key_down("ArrowRight"), key_down("ArrowLeft"))
`;

  const treeRes = await runSource(src, { engine: "tree", canvas: mockCanvas });
  const vmRes = await runSource(src, { engine: "vm", canvas: mockCanvas });

  assert.deepEqual(treeRes.output, ["true false"]);
  assert.deepEqual(vmRes.output, ["true false"]);
  assert.equal(ops.length, 10);
  assert.equal(ops[0], "clear:#000");
  assert.equal(ops[4], "text:5,15,Hi,#ff0");
});

test("VS Code extension manifests and grammars are valid JSON", () => {
  const files = [
    "editors/vscode-phantom/package.json",
    "editors/vscode-phantom/language-configuration.json",
    "editors/vscode-phantom/syntaxes/phantom.tmLanguage.json",
    "editors/vscode-phantom/snippets/phantom.code-snippets",
  ];
  for (const file of files) {
    const parsed = JSON.parse(readFileSync(resolve(file), "utf8"));
    assert.ok(parsed && typeof parsed === "object");
  }

  const req = createRequire(import.meta.url);
  const core = req(resolve("editors/vscode-phantom/phantom-lang-core.cjs")) as {
    tokenize: (s: string) => unknown[];
    parse: (t: unknown[]) => unknown;
    TypeChecker: new () => { checkProgram: (p: unknown, env: unknown) => unknown };
    createGlobalTypeEnv: () => unknown;
    PhantomError: typeof PhantomError;
  };
  const validProg = core.parse(core.tokenize("let x: whole = 42\nprint(x)\n"));
  new core.TypeChecker().checkProgram(validProg, core.createGlobalTypeEnv());
  assert.throws(
    () => {
      const badProg = core.parse(core.tokenize('let x: whole = "bad"\n'));
      new core.TypeChecker().checkProgram(badProg, core.createGlobalTypeEnv());
    },
    (err: unknown) => err instanceof core.PhantomError && err.phase === "TypeError",
  );
});

test("abs, sqrt, read_file, and write_file work on both tree-walker and VM", async () => {
  const dir = mkdtempSync(join(tmpdir(), "phantom-files-"));
  try {
    const src = `
let a = abs(-12)
let b = abs(-3.5)
let s = sqrt(16)
write_file("note.txt", "a={a}, b={b}, s={s}")
let content = read_file("note.txt")
print(content)
`;
    const treeRes = await runSource(src, { engine: "tree", baseDir: dir });
    const vmRes = await runSource(src, { engine: "vm", baseDir: dir });
    assert.deepEqual(treeRes.output, ["a=12, b=3.5, s=4"]);
    assert.deepEqual(vmRes.output, ["a=12, b=3.5, s=4"]);

    await assert.rejects(
      async () => await runSource(`print(sqrt(-4))`, { engine: "vm" }),
      (err: unknown) => err instanceof PhantomError && err.phase === "RuntimeError",
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("code formatter normalizes indentation and spacing while preserving comments and strings", () => {
  const messy = [
    "# Sample comment",
    "fn  add( a:whole,b:whole ) ->whole:",
    "  let d={\"x\":-5, \"y\":1+2}",
    "  return a+b  # inline",
    "",
    "",
    "print(add(3,4))",
  ].join("\n");

  const expected = [
    "# Sample comment",
    "fn add(a: whole, b: whole) -> whole:",
    '    let d = {"x": -5, "y": 1 + 2}',
    "    return a + b # inline",
    "",
    "print(add(3, 4))",
    "",
  ].join("\n");

  assert.equal(formatSource(messy), expected);
});

test("auto-graded lesson challenges validate solved submissions cleanly", async () => {
  const { lessons } = loadLessonCatalog(resolve("examples"));
  const withChallenges = lessons.filter((l) => l.challenge);
  assert.equal(withChallenges.length, 6);

  // Verify Lesson 1 and Lesson 4 challenges pass when expected criteria are met
  const l1 = withChallenges[0]!;
  const l1Inputs = [...(l1.challenge!.testInputs ?? [])];
  const l1Res = await runSource(l1.code, {
    baseDir: resolve("examples"),
    stdin: () => l1Inputs.shift() ?? "",
    promptWriter: () => {},
  });
  for (const sub of l1.challenge!.requiredSubstrings) {
    assert.ok(l1Res.output.join("\n").includes(sub));
  }

  const l4 = withChallenges[3]!;
  const l4Res = await runSource(l4.code + (l4.challenge!.appendCode ?? ""), {
    baseDir: resolve("examples"),
  });
  for (const sub of l4.challenge!.requiredSubstrings) {
    assert.ok(l4Res.output.join("\n").includes(sub));
  }
});
