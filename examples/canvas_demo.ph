# 2D Bouncing Ball & Interactive Paddle Demo
# Use Left / Right Arrow keys to move the paddle!

let ball_x = 210
let ball_y = 80
let vx = 4
let vy = 3
let paddle_x = 165
let score = 0

repeat 300 times:
    if key_down("ArrowLeft") and paddle_x > 10:
        paddle_x = paddle_x - 7
    if key_down("ArrowRight") and paddle_x < 320:
        paddle_x = paddle_x + 7

    ball_x = ball_x + vx
    ball_y = ball_y + vy

    if ball_x is at most 12 or ball_x is at least 408:
        vx = -vx
    if ball_y is at most 12:
        vy = -vy

    # Bounce off paddle
    if ball_y is at least 206 and ball_y is at most 218 and ball_x is at least paddle_x and ball_x is at most paddle_x + 90 and vy > 0:
        vy = -vy
        score = score + 1

    if ball_y > 235:
        clear_screen("#0f172a")
        draw_text(135, 115, "Game Over! Score: {score}", "#f87171")
        break

    clear_screen("#0f172a")
    draw_rect(paddle_x, 215, 90, 12, "#38bdf8")
    draw_circle(ball_x, ball_y, 10, "#34d399")
    draw_text(14, 24, "Score: {score}", "#e2e8f0")
    wait(20)
