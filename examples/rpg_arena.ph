# P.H.A.N.T.O.M. Intense Demo: Tactical RPG Boss Arena

record Hero:
    name: text
    hp: whole
    max_hp: whole
    mana: whole
    level: whole

record Boss:
    name: text
    hp: whole
    phase: whole

# Higher-order damage calculator using a lambda bonus
fn compute_hit(base: whole, crit_chance: whole, modifier: fn(whole) -> whole) -> whole:
    let roll = random(1, 100)
    let raw = modifier(base)
    if roll is at most crit_chance:
        print("  >> CRITICAL HIT!")
        return raw * 2
    return raw

# Recursive Fibonacci shield scaling
fn arcane_shield(level: whole) -> whole:
    if level <= 1:
        return 5
    return arcane_shield(level - 1) + arcane_shield(level - 2)

fn boss_title(hp: whole) -> text:
    when hp:
        is 90 to 150:
            return "Enraged Titan"
        is 40 to 89:
            return "Wounded Colossal"
        is 1 to 39:
            return "Desperate Shadow"
        otherwise:
            return "Defeated"

print("==========================================")
print("   P.H.A.N.T.O.M. TACTICAL BOSS ARENA")
print("==========================================")

let hero_name = trim(ask("Enter your hero name: "))
if hero_name is "":
    hero_name = "PhantomKnight"

let hero = Hero(hero_name, 100, 100, 50, 5)
let boss = Boss("NullPointer Dragon", 120, 1)

let bag: dict of text to whole = {
    "potion": 3,
    "elixir": 1
}

let battle_log: list of text = []
let turn = 0

while hero.hp > 0 and boss.hp > 0:
    turn = turn + 1
    print("\n--- Turn {turn} ---")
    print("{hero.name} | HP: {hero.hp}/{hero.max_hp} | Mana: {hero.mana} | Bag: {bag}")
    print("{boss.name} ({boss_title(boss.hp)}) | HP: {boss.hp}")
    print("Choose: [1] Slash  [2] Fireball (15 mana)  [3] Potion  [4] Elixir  [5] Run")

    let choice = 0
    try:
        choice = whole(trim(ask("Action (1-5): ")))
    catch err:
        print("Invalid input ({err}) — skipping turn!")
        choice = 0

    when choice:
        is 1:
            let dmg = compute_hit(18, 25, fn(x: whole) -> whole: x + hero.level)
            boss.hp = max(0, boss.hp - dmg)
            print("You slashed {boss.name} for {dmg} damage!")
            push(battle_log, "T{turn}: Slash {dmg}")
        is 2:
            if hero.mana is at least 15:
                hero.mana = hero.mana - 15
                let dmg = compute_hit(28, 35, fn(x: whole) -> whole: x + arcane_shield(hero.level))
                boss.hp = max(0, boss.hp - dmg)
                print("FIREBALL explodes for {dmg} damage!")
                push(battle_log, "T{turn}: Fireball {dmg}")
            else:
                print("Not enough mana!")
                continue
        is 3:
            if bag["potion"] > 0:
                bag["potion"] = bag["potion"] - 1
                let healed = min(hero.max_hp, hero.hp + 35) - hero.hp
                hero.hp = hero.hp + healed
                print("Drank potion and recovered {healed} HP!")
                push(battle_log, "T{turn}: Heal +{healed}")
            else:
                print("No potions left!")
                continue
        is 4:
            if bag["elixir"] > 0:
                bag["elixir"] = bag["elixir"] - 1
                hero.mana = hero.mana + 35
                print("Drank elixir! +35 Mana!")
                push(battle_log, "T{turn}: Elixir")
            else:
                print("No elixirs left!")
                continue
        is 5:
            print("You retreated safely to regroup!")
            break
        otherwise:
            print("Hesitated...")

    if boss.hp <= 0:
        break

    # Boss counterattack scales up below 60 HP
    if boss.hp < 60 and boss.phase is 1:
        boss.phase = 2
        print("!! {boss.name} enters PHASE 2 !!")

    let incoming = random(10, 18) * boss.phase
    let blocked = min(incoming, arcane_shield(3))
    let taken = max(0, incoming - blocked)
    hero.hp = max(0, hero.hp - taken)
    print("{boss.name} strikes for {incoming} (shield blocked {blocked}) -> -{taken} HP!")

print("\n=== BATTLE SUMMARY ===")
if boss.hp is 0:
    print("VICTORY! {hero.name} defeated {boss.name} in {turn} turns!")
elif hero.hp is 0:
    print("DEFEAT! {hero.name} fell on turn {turn}.")
else:
    print("Battle ended early on turn {turn}.")

print("Combat Log ({len(battle_log)} moves):")
for entry in battle_log:
    print("  * {entry}")
