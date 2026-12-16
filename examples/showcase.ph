# Phantom Showcase — Built for Readability

import "math_utils.ph"

let ada = Student("Ada", 98)
print("Student: {ada.name}, Score: {ada.score}, Grade: {letter_grade(ada.score)}")

ada.score = 95
if ada.score is at least 90 and ada.name is not "":
    print("{ada.name} is on the honor roll! Passed: {passed(ada.score)}")

# Repeat loops read like plain English
repeat 3 times:
    print("Keep building!")

# Inclusive 'to' ranges & list built-ins
let scores = [88, 95, 72, 100]
print("Lowest: {min(scores)}, Highest: {max(scores)}")

let tags = split("clean,readable,typed", ",")
print("Joined tags: {join(tags, " | ")}")

# Higher-order functions and lambdas
fn map_numbers(items: list of whole, transform: fn(whole) -> whole) -> list of whole:
    let result: list of whole = []
    for item in items:
        push(result, transform(item))
    return result

let squares = map_numbers(1 to 5, fn(x: whole) -> whole: x * x)
print("Squares of 1 to 5: {squares}")
