# Mini Text Adventure Game in Phantom

let descriptions: dict of text to text = {
    "hall": "You are in a sunlit school hallway. A door leads 'north' to the Lab.",
    "lab": "You are in the Computer Lab! A shiny 'key' sits on a desk. 'south' returns to the Hallway, 'east' goes to the Roof.",
    "roof": "You stepped onto the rooftop garden! Fresh air and city views everywhere."
}

let room = "hall"
let inventory: list of text = []

print("=== The Phantom School Adventure ===")
print("Commands: look, north, south, east, take, bag, quit\n")
print(descriptions[room])

while true:
    let cmd = lower(trim(ask("\n> ")))

    when cmd:
        is "quit", "exit":
            print("Thanks for playing!")
            break
        is "look":
            print(descriptions[room])
        is "north":
            if room is "hall":
                room = "lab"
                print(descriptions[room])
            else:
                print("You can't go north from here.")
        is "south":
            if room is "lab":
                room = "hall"
                print(descriptions[room])
            else:
                print("You can't go south from here.")
        is "east":
            if room is "lab":
                if contains(inventory, "key"):
                    room = "roof"
                    print("You unlock the door with your key!")
                    print(descriptions[room])
                else:
                    print("The roof door is locked. Maybe look around the lab?")
            else:
                print("There is no door to the east here.")
        is "take":
            if room is "lab" and not contains(inventory, "key"):
                push(inventory, "key")
                print("You picked up the shiny key!")
            else:
                print("Nothing here to take.")
        is "bag", "inventory":
            if len(inventory) is 0:
                print("Your bag is empty.")
            else:
                print("Bag: {join(inventory, ", ")}")
        otherwise:
            print("I don't understand '{cmd}'. Try: look, north, south, east, take, bag, quit.")
