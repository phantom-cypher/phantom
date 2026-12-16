# Reusable module demonstrating records and 'when' branching

record Student:
    name: text
    score: whole

fn letter_grade(score: whole) -> text:
    when score:
        is 90 to 100:
            return "A"
        is 80 to 89:
            return "B"
        is 70 to 79:
            return "C"
        is 60 to 69:
            return "D"
        otherwise:
            return "F"

fn passed(score: whole) -> bool:
    return score is at least 60
