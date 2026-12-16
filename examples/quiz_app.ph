# Interactive Student Quiz App in Phantom

record Question:
    prompt: text
    answer: text
    topic: text

let questions: list of Question = [
    Question("What keyword creates a custom data type in Phantom?", "record", "syntax"),
    Question("What does 1 to 3 evaluate to? (write as [a, b, c])", "[1, 2, 3]", "ranges"),
    Question("Which type holds whole numbers in Phantom?", "whole", "types"),
    Question("What keyword handles errors safely alongside 'try'?", "catch", "safety")
]

let topic_scores: dict of text to whole = {}
let correct = 0

print("=== Phantom Study Quiz ===")
print("Answer {len(questions)} quick questions!\n")

for q in questions:
    print("[{upper(q.topic)}] {q.prompt}")
    let reply = lower(trim(ask("Your answer: ")))

    if not has_key(topic_scores, q.topic):
        topic_scores[q.topic] = 0

    if reply is lower(q.answer):
        print("Correct!\n")
        correct = correct + 1
        topic_scores[q.topic] = topic_scores[q.topic] + 1
    else:
        print("Not quite — the answer is '{q.answer}'.\n")

print("=== Final Score: {correct} / {len(questions)} ===")
for topic in keys(topic_scores):
    print("  {topic}: {topic_scores[topic]} point(s)")
