# Interactive Guess-the-Number Game in Phantom

let secret = random(1, 20)
let tries = 0
let won = false

print("I picked a secret number between 1 and 20!")
print("You have 5 guesses. Good luck!")

repeat 5 times:
    tries = tries + 1
    let raw = ask("Guess #{tries}: ")
    let guess = whole(raw)

    if guess is secret:
        print("You got it in {tries} tries! The number was {secret}.")
        won = true
        break
    elif guess < secret:
        print("Too low!")
    else:
        print("Too high!")

if not won:
    print("Out of guesses! The secret number was {secret}.")
