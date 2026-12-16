import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { runInNewContext } from "node:vm";
import { buildOfflinePlaygroundHtml } from "../scripts/build_offline.ts";
import { PhantomError, PhantomSession, checkSource, runSource } from "../src/phantom.ts";
import { createPlaygroundServer } from "../src/playground_server.ts";

test("variables, inference, arithmetic, and integer division", async () => {
  const res = await runSource(`
let a = 7
let b: int = 2
let c = a / b
let d = 7.0 / 2.0
print(c, d)
`);
  assert.deepEqual(res.output, ["3 3.5"]);
});

test("functions, recursion, if/elif/else, and loops", async () => {
  const res = await runSource(`
fn fact(n: int) -> int:
    if n <= 1:
        return 1
    else:
        return n * fact(n - 1)

let total = 0
for i in range(1, 6):
    if i == 3:
        continue
    total = total + i

print(fact(5), total)
`);
  assert.deepEqual(res.output, ["120 12"]);
});

test("first-class functions, lambdas, and list generics", async () => {
  const res = await runSource(`
fn apply_twice(f: fn(int) -> int, x: int) -> int:
    return f(f(x))

let nums: list[int] = []
push(nums, 10)
push(nums, 20)
nums[0] = 5
let last = pop(nums)
print(apply_twice(fn(n: int) -> int: n + 3, 4), nums, last)
`);
  assert.deepEqual(res.output, ["10 [5] 20"]);
});

test("closures capture lexical scope", async () => {
  const res = await runSource(`
fn make_adder(base: int) -> fn(int) -> int:
    return fn(x: int) -> int: base + x

let add10 = make_adder(10)
print(add10(7))
`);
  assert.deepEqual(res.output, ["17"]);
});

test("short-circuit logical operators", async () => {
  const res = await runSource(`
let xs: list[int] = []
let safe_and = len(xs) > 0 and xs[0] == 1
let safe_or = len(xs) == 0 or xs[0] == 1
print(safe_and, safe_or)
`);
  assert.deepEqual(res.output, ["false true"]);
});

test("static type checker catches mismatches before execution", () => {
  assert.throws(
    () => checkSource(`let x: int = "hello"`),
    (err: unknown) => err instanceof PhantomError && err.phase === "TypeError",
  );

  assert.throws(
    () =>
      checkSource(`
fn broken(flag: bool) -> int:
    if flag:
        return 1
`),
    (err: unknown) =>
      err instanceof PhantomError &&
      err.phase === "TypeError" &&
      err.message.includes("not all paths return"),
  );

  assert.throws(
    () => checkSource(`let xs = []`),
    (err: unknown) =>
      err instanceof PhantomError &&
      err.phase === "TypeError" &&
      err.message.includes("empty list"),
  );

  assert.throws(
    () => checkSource(`break`),
    (err: unknown) => err instanceof PhantomError && err.phase === "TypeError",
  );
});

test("string interpolation supports expressions, nested quotes, and escapes", async () => {
  const res = await runSource(`
fn greet(who: text) -> text:
    return "Hi {who}"

let name: text = "Ada"
let age: whole = 14
print("Hello, {name}! Next year: {age + 1}.")
print("Greeting: {greet("Grace")} \\{literal\\}")
`);
  assert.deepEqual(res.output, [
    "Hello, Ada! Next year: 15.",
    "Greeting: Hi Grace {literal}",
  ]);
});

test("inclusive 'to' ranges and 'repeat ... times' loops", async () => {
  const res = await runSource(`
let sum = 0
for i in 1 to 5:
    sum = sum + i

let empty = 5 to 1

let times = 3
let ticks = 0
repeat times times:
    ticks = ticks + 1

let stopped = 0
repeat 10 times:
    stopped = stopped + 1
    if stopped == 4:
        break

print(sum, empty, ticks, stopped)
`);
  assert.deepEqual(res.output, ["15 [] 3 4"]);
});

test("plain-English types, aliases, list of T, and conversion built-ins", async () => {
  const res = await runSource(`
let score: whole = whole("42")
let gpa: decimal = decimal(4)
let label: text = text(score)
let items: list of text = ["a", "b"]
let nums: list[int] = 1 to 2 + 1
print(type_of(score), type_of(gpa), type_of(label), items, nums)
`);
  assert.deepEqual(res.output, ["whole decimal text [\"a\", \"b\"] [1, 2, 3]"]);
});

test("student-friendly error hints for typos, condition '=', and void interpolation", () => {
  assert.throws(
    () =>
      checkSource(`
let counter = 1
print(countr)
`),
    (err: unknown) =>
      err instanceof PhantomError &&
      err.phase === "TypeError" &&
      err.message.includes("Did you mean 'counter'?"),
  );

  assert.throws(
    () =>
      checkSource(`
let x = 5
if x = 5:
    print(x)
`),
    (err: unknown) =>
      err instanceof PhantomError &&
      err.phase === "ParseError" &&
      err.message.includes("Use '=='"),
  );

  assert.throws(
    () =>
      checkSource(`
fn noop() -> void:
    print("hi")
let msg = "val: {noop()}"
`),
    (err: unknown) =>
      err instanceof PhantomError &&
      err.phase === "TypeError" &&
      err.message.includes("void"),
  );
});

test("natural comparisons: is, is not, at least, at most", async () => {
  const res = await runSource(`
let x = 10
let a = x is 10
let b = x is not 5
let c = x at least 10
let d = x is at least 11
let e = x at most 10
let f = x is at most 9
let g = 1 + 2 is at least 3
print(a, b, c, d, e, f, g)
`);
  assert.deepEqual(res.output, ["true true true false true false true"]);
});

test("when branching with values, lists/ranges, otherwise, and return checks", async () => {
  const res = await runSource(`
fn describe(n: whole) -> text:
    when n:
        is 0:
            return "zero"
        is 1, 2:
            return "tiny"
        is 3 to 5:
            return "small"
        otherwise:
            return "big"

print(describe(0), describe(2), describe(4), describe(9))
`);
  assert.deepEqual(res.output, ["zero tiny small big"]);

  assert.throws(
    () =>
      checkSource(`
fn missing_otherwise(n: whole) -> text:
    when n:
        is 1:
            return "one"
`),
    (err: unknown) =>
      err instanceof PhantomError &&
      err.phase === "TypeError" &&
      err.message.includes("not all paths return"),
  );
});

test("records: construction, field read/write, equality, and typo hints", async () => {
  const res = await runSource(`
record Player:
    name: text
    hp: whole

let p1 = Player("Kai", 100)
let p2 = Player("Kai", 100)
let same_before = p1 is p2
p1.hp = 85
let same_after = p1 is p2
print(p1, p1.hp, type_of(p1), same_before, same_after)
`);
  assert.deepEqual(res.output, ['Player(name: "Kai", hp: 85) 85 Player true false']);

  assert.throws(
    () =>
      checkSource(`
record Item:
    price: whole
let it = Item(10)
print(it.pric)
`),
    (err: unknown) =>
      err instanceof PhantomError &&
      err.phase === "TypeError" &&
      err.message.includes("Did you mean 'price'?"),
  );
});

test("ask input (async & sync) and new math/text built-ins", async () => {
  const answers = ["Ada", "4"];
  const prompts: string[] = [];
  const res = await runSource(
    `
let name = ask("Name? ")
let num = whole(ask("Number? "))
let r = random(5, 5)
let rounded = round(3.6)
let lo = min([9, 2, 7])
let hi = max(12, 19)
let words = split("a-b-c", "-")
let joined = join(words, ":")
print("Hi {name}", num * 2, r, rounded, lo, hi, joined)
`,
    {
      stdin: async () => answers.shift() ?? "",
      promptWriter: (p) => prompts.push(p),
    },
  );
  assert.deepEqual(prompts, ["Name? ", "Number? "]);
  assert.deepEqual(res.output, ["Hi Ada 8 5 4 2 19 a:b:c"]);
});

test("import modules shares functions and records and rejects circular imports", async () => {
  const res = await runSource(
    `
import "math_utils.ph"
let s = Student("Mia", 91)
print(s.name, letter_grade(s.score), passed(s.score))
`,
    { baseDir: resolve("examples") },
  );
  assert.deepEqual(res.output, ["Mia A true"]);

  const dir = mkdtempSync(join(tmpdir(), "phantom-import-"));
  try {
    writeFileSync(join(dir, "a.ph"), 'import "b.ph"\nlet x = 1\n');
    writeFileSync(join(dir, "b.ph"), 'import "a.ph"\nlet y = 2\n');
    assert.throws(
      () => checkSource('import "a.ph"\n', { baseDir: dir }),
      (err: unknown) =>
        err instanceof PhantomError &&
        err.phase === "TypeError" &&
        err.message.includes("Circular import"),
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("dictionaries: literals, annotations, indexing, iteration, and helpers", async () => {
  const res = await runSource(`
let scores: dict of text to whole = {
    "Ada": 98,
    "Grace": 100
}
scores["Linus"] = 95
scores["Ada"] = 99
let empty: dict[text, whole] = {}
let removed = remove(scores, "Grace")
let summary: list of text = []
for k in scores:
    push(summary, "{k}:{scores[k]}")
print(len(scores), len(empty), removed, has_key(scores, "Ada"), has_key(scores, "Grace"), type_of(scores), join(summary, ","))
print(values(scores))
`);
  assert.deepEqual(res.output, [
    "2 0 true true false dict Ada:99,Linus:95",
    "[99, 95]",
  ]);

  assert.throws(
    () => checkSource(`let d = {}`),
    (err: unknown) =>
      err instanceof PhantomError &&
      err.phase === "TypeError" &&
      err.message.includes("empty dict"),
  );

  await assert.rejects(
    async () =>
      await runSource(`
let d = {"a": 1}
print(d["missing"])
`),
    (err: unknown) => err instanceof PhantomError && err.phase === "RuntimeError",
  );
});

test("try/catch handles runtime errors safely and preserves return semantics", async () => {
  const res = await runSource(`
fn safe_parse(raw: text) -> whole:
    try:
        return whole(raw)
    catch err:
        print("Caught: {err}")
        return -1

let a = safe_parse("42")
let b = safe_parse("oops")
try:
    let x = 1 / 0
catch:
    print("Zero caught")
print(a, b)
`);
  assert.deepEqual(res.output, [
    "Caught: Cannot parse 'oops' as whole number.",
    "Zero caught",
    "42 -1",
  ]);
});

test("string helpers: trim, upper, lower, and contains across text/list/dict", async () => {
  const res = await runSource(`
let raw = "  Hello Phantom  "
let clean = trim(raw)
let xs = [10, 20, 30]
let d = {"key": 1}
print(upper(clean), lower(clean), contains(clean, "Phantom"), contains(xs, 20), contains(d, "key"))
`);
  assert.deepEqual(res.output, ["HELLO PHANTOM hello phantom true true true"]);
});

test("student sample projects (quiz_app.ph and adventure.ph) run cleanly", async () => {
  const quizSrc = readFileSync(resolve("examples/quiz_app.ph"), "utf8");
  const quizAnswers = ["record", "[1, 2, 3]", "whole", "catch"];
  const quizRes = await runSource(quizSrc, {
    baseDir: resolve("examples"),
    stdin: () => quizAnswers.shift() ?? "",
    promptWriter: () => {},
  });
  assert.ok(quizRes.output.some((line) => line.includes("Final Score: 4 / 4")));

  const advSrc = readFileSync(resolve("examples/adventure.ph"), "utf8");
  const advCmds = ["north", "take", "bag", "east", "quit"];
  const advRes = await runSource(advSrc, {
    baseDir: resolve("examples"),
    stdin: () => advCmds.shift() ?? "quit",
    promptWriter: () => {},
  });
  assert.ok(advRes.output.some((line) => line.includes("rooftop garden")));
});

test("browser playground server serves UI, runtime JS, examples, check, and run APIs", async () => {
  const server = createPlaygroundServer();
  await new Promise<void>((resolveListen) => server.listen(0, "127.0.0.1", resolveListen));
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    const htmlRes = await fetch(`${baseUrl}/`);
    assert.equal(htmlRes.status, 200);
    const html = await htmlRes.text();
    assert.ok(html.includes("P.H.A.N.T.O.M. Playground"));
    assert.ok(html.includes("/phantom-runtime.js"));

    const rtRes = await fetch(`${baseUrl}/phantom-runtime.js`);
    assert.equal(rtRes.status, 200);
    const rtJs = await rtRes.text();
    assert.ok(rtJs.includes("PhantomOffline"));

    const exRes = await fetch(`${baseUrl}/api/examples`);
    const exJson = (await exRes.json()) as { examples: Array<{ id: string }> };
    assert.ok(exJson.examples.length >= 9);

    const checkRes = await fetch(`${baseUrl}/api/check`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: "let x: whole = 10\n" }),
    });
    const checkJson = (await checkRes.json()) as { ok: boolean };
    assert.equal(checkJson.ok, true);

    const runRes = await fetch(`${baseUrl}/api/run`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        code: 'let who = ask("Who? ")\nprint("Hi {who}!")\n',
        inputs: ["Student"],
      }),
    });
    const runJson = (await runRes.json()) as { ok: boolean; output: string[] };
    assert.equal(runJson.ok, true);
    assert.deepEqual(runJson.output, ["Who? Student", "Hi Student!"]);
  } finally {
    await new Promise<void>((resolveClose) => server.close(() => resolveClose()));
  }
});

test("offline standalone HTML streams print and awaits live onAsk input in isolated VM", async () => {
  const dir = mkdtempSync(join(tmpdir(), "phantom-offline-"));
  try {
    const outPath = join(dir, "phantom-offline.html");
    buildOfflinePlaygroundHtml(outPath);
    const html = readFileSync(outPath, "utf8");
    const match = html.match(/<script>\s*(\(function \(global\) \{[\s\S]*?\}\)\(typeof window[\s\S]*?\);)\s*<\/script>/);
    assert.ok(match, "Expected inline PhantomOffline script inside HTML");

    const sandbox: Record<string, unknown> = {
      performance,
      setTimeout,
    };
    sandbox.globalThis = sandbox;
    runInNewContext(match[1]!, sandbox);

    const offline = sandbox.PhantomOffline as {
      lessons: Array<{ id: string; code: string }>;
      check: (code: string) => { ok: boolean; phase?: string };
      run: (
        code: string,
        opts?: {
          inputs?: string[];
          onPrint?: (line: string) => void;
          onAsk?: (label: string) => Promise<string>;
        },
      ) => Promise<{ ok: boolean; output?: string[] }>;
    };

    assert.ok(offline.lessons.length >= 9);
    assert.equal(offline.check("let x: whole = 5").ok, true);
    assert.equal(offline.check('let x: whole = "bad"').phase, "TypeError");

    const events: string[] = [];
    const res = await offline.run(
      `
import "math_utils.ph"
print("Starting...")
let name = ask("Name? ")
let s = Student(name, 95)
let notes = {"grade": letter_grade(s.score)}
print("{s.name}: {notes["grade"]}")
`,
      {
        onPrint(line) {
          events.push(`print:${line}`);
        },
        async onAsk(label) {
          events.push(`ask:${label}`);
          return "Ada";
        },
      },
    );
    assert.equal(res.ok, true);
    assert.deepEqual(events, ["print:Starting...", "ask:Name? ", "print:Ada: A"]);
    assert.deepEqual([...(res.output ?? [])], ["Starting...", "Name? Ada", "Ada: A"]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("runtime errors report out-of-bounds and division by zero", async () => {
  await assert.rejects(
    async () => await runSource(`let x = 10 / 0`),
    (err: unknown) => err instanceof PhantomError && err.phase === "RuntimeError",
  );

  await assert.rejects(
    async () =>
      await runSource(`
let xs = [1, 2]
print(xs[5])
`),
    (err: unknown) => err instanceof PhantomError && err.phase === "RuntimeError",
  );
});

test("REPL session preserves state across inputs and rolls back on error", async () => {
  const out: string[] = [];
  const session = new PhantomSession({ stdout: (line) => out.push(line) });

  await session.eval("let x = 42");
  await assert.rejects(
    async () => await session.eval("let y = x + true"),
    (err: unknown) => err instanceof PhantomError && err.phase === "TypeError",
  );
  await session.eval("print(x)");
  assert.deepEqual(out, ["42"]);
});
