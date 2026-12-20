import { readFileSync } from "node:fs";
import { join } from "node:path";

export interface LessonChallenge {
  prompt: string;
  testInputs?: string[];
  requiredSubstrings: string[];
  appendCode?: string;
  hint: string;
}

export interface LessonItem {
  id: string;
  title: string;
  description: string;
  goal: string;
  code: string;
  sampleInputs: string[];
  challenge?: LessonChallenge;
}

export function loadLessonCatalog(examplesDir: string): {
  lessons: LessonItem[];
  virtualFiles: Record<string, string>;
} {
  const safeRead = (name: string): string => {
    try {
      return readFileSync(join(examplesDir, name), "utf8");
    } catch {
      return "";
    }
  };

  const virtualFiles: Record<string, string> = {
    "math_utils.ph": safeRead("math_utils.ph"),
  };

  const lessons: LessonItem[] = [
    {
      id: "lesson-1",
      title: "1. Hello & Ask",
      description: "Collect user input with ask(), use plain-English types, and {expression} interpolation.",
      goal: "Click Run to try it, then click Check Challenge to verify your program greets any name and prints age + 1!",
      code: [
        'let name: text = trim(ask("What is your name? "))',
        'let age: whole = whole(ask("How old are you? "))',
        "",
        'print("Nice to meet you, {name}!")',
        'print("Next year you will be {age + 1}.")',
      ].join("\n"),
      sampleInputs: ["Ada", "14"],
      challenge: {
        prompt: "Must greet the entered name and print age + 1.",
        testInputs: ["Bright", "15"],
        requiredSubstrings: ["Bright", "16"],
        hint: "Keep both ask() prompts and print both the entered name and {age + 1}.",
      },
    },
    {
      id: "lesson-2",
      title: "2. Decisions",
      description: "if / elif / else with natural comparisons: is, is not, at least, at most.",
      goal: "Change 'score' to 100 so your program prints 'Perfect score!', then click Check Challenge.",
      code: [
        "let score = 88",
        'let mode = "practice"',
        "",
        "if score is 100:",
        '    print("Perfect score!")',
        "elif score is at least 80:",
        '    print("Great job! You passed with {score}.")',
        "else:",
        '    print("Keep practicing!")',
        "",
        'if mode is not "exam":',
        '    print("Practice mode: unlimited tries!")',
      ].join("\n"),
      sampleInputs: [],
      challenge: {
        prompt: "Update 'score' so the output prints 'Perfect score!'.",
        requiredSubstrings: ["Perfect score!"],
        hint: "Set 'let score = 100' on line 1!",
      },
    },
    {
      id: "lesson-3",
      title: "3. Loops & Ranges",
      description: "repeat N times: and inclusive 'to' ranges like 1 to 5.",
      goal: "Update the 'for' loop to sum 1 to 10 (total = 55), then click Check Challenge!",
      code: [
        "repeat 3 times:",
        '    print("Phantom makes loops easy!")',
        "",
        "let total = 0",
        "for n in 1 to 5:",
        "    total = total + n",
        'print("Sum is {total}")',
      ].join("\n"),
      sampleInputs: [],
      challenge: {
        prompt: "Sum 1 to 10 so the output includes '55'.",
        requiredSubstrings: ["55"],
        hint: "Change 'for n in 1 to 5:' to 'for n in 1 to 10:'.",
      },
    },
    {
      id: "lesson-4",
      title: "4. Functions & When",
      description: "Typed functions and clean 'when' branching with ranges.",
      goal: "Test or customize grade_label(score) so grade_label(75) returns a 'C' grade.",
      code: [
        "fn grade_label(score: whole) -> text:",
        "    when score:",
        "        is 90 to 100:",
        '            return "A — Awesome!"',
        "        is 80 to 89:",
        '            return "B — Great job!"',
        "        is 70 to 79:",
        '            return "C — Good effort!"',
        "        otherwise:",
        '            return "Keep going!"',
        "",
        "for s in [95, 82, 74, 58]:",
        '    print("Score {s}: {grade_label(s)}")',
      ].join("\n"),
      sampleInputs: [],
      challenge: {
        prompt: "grade_label(75) must return a 'C' grade.",
        appendCode: '\nprint("GRADE75:" + grade_label(75))',
        requiredSubstrings: ["GRADE75:C"],
        hint: "Ensure 'when score:' returns a string starting with 'C' for scores 70 to 79.",
      },
    },
    {
      id: "lesson-5",
      title: "5. Lists & Dicts",
      description: "list of T, dict of K to V, push, keys, and contains.",
      goal: "Add points[\"art\"] = 92 (any score) to the dictionary, then click Check Challenge!",
      code: [
        "let points: dict of text to whole = {",
        '    "math": 95,',
        '    "science": 90',
        "}",
        'points["coding"] = 100',
        "",
        "for subject in keys(points):",
        '    print("{upper(subject)}: {points[subject]}")',
        "",
        'let tags = split("fast,clean,typed", ",")',
        'print("Contains clean? {contains(tags, "clean")}")',
      ].join("\n"),
      sampleInputs: [],
      challenge: {
        prompt: "Include an 'art' entry in 'points' so 'ART:' is printed.",
        requiredSubstrings: ["ART:", "Contains clean? true"],
        hint: "Add `points[\"art\"] = 92` before the `for subject in keys(points):` loop.",
      },
    },
    {
      id: "lesson-6",
      title: "6. Records & Try/Catch",
      description: "Custom record types, module imports, and safe try/catch error handling.",
      goal: "Change whole(\"oops\") to whole(\"42\") inside try: so it prints 42, then click Check Challenge!",
      code: [
        'import "math_utils.ph"',
        "",
        'let ada = Student("Ada", 96)',
        'print("{ada.name} -> grade {letter_grade(ada.score)}")',
        "",
        "try:",
        '    let parsed = whole("oops")',
        "    print(parsed)",
        "catch err:",
        '    print("Safely caught error: {err}")',
      ].join("\n"),
      sampleInputs: [],
      challenge: {
        prompt: "Parse '42' inside the try block so 42 is printed.",
        requiredSubstrings: ["Ada -> grade A", "42"],
        hint: 'Change `whole("oops")` to `whole("42")` inside the `try:` block.',
      },
    },
    {
      id: "project-quiz",
      title: "Project: Study Quiz",
      description: "Interactive quiz using records, dicts, and ask().",
      goal: "Click Run and answer right inside the terminal (or click Fill Demo Answers).",
      code: safeRead("quiz_app.ph"),
      sampleInputs: ["record", "[1, 2, 3]", "whole", "catch"],
    },
    {
      id: "project-adventure",
      title: "Project: Adventure",
      description: "Text adventure game using dict, when, and contains().",
      goal: "Explore the hallway, lab, and rooftop garden with commands like north, take, bag, east!",
      code: safeRead("adventure.ph"),
      sampleInputs: ["north", "take", "bag", "east", "quit"],
    },
    {
      id: "project-guess",
      title: "Project: Guess Game",
      description: "Guess the secret number between 1 and 20.",
      goal: "Play right inside the Interactive Terminal!",
      code: safeRead("guess_game.ph"),
      sampleInputs: ["10", "15", "12", "8", "5"],
    },
    {
      id: "project-canvas",
      title: "Project: 2D Bounce Game",
      description: "2D canvas graphics, animation loop with wait(), and Arrow-key controls.",
      goal: "Click Run, then click outside the code box and use Left/Right Arrow keys to bounce the ball!",
      code: safeRead("canvas_demo.ph"),
      sampleInputs: [],
    },
  ];

  return { lessons, virtualFiles };
}
