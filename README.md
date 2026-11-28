# Diff two texts faster — a makefun-diff drop-in

[![make.fun · diff-speed-01-run-20261126](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/vhigor/diff-speed-01-run-20261126/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/vhigor/diff-speed-01-run-20261126/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)

Entry for the make.fun bounty "Diff two texts faster" (https://make.fun/bounty/diff-speed-01-run-20261126).

`solve.js` exports `run(input)`, which returns exactly the patch makefun-diff 1.0.0 returns for
`{ old, new }` — same edit script, same tie-breaks, byte for byte — computed faster: lines are interned to
integer ids once, and Myers's greedy search keeps its furthest-x table in one triangular `Int32Array`
instead of allocating a path object per step. The script is recovered by walking that table back with the
reference's own candidate rule (furthest into the old text, deletion on a tie), so no output difference is
traded for speed.

`main.ts` is the harness driver: it reads `/input/cases.json`, answers each case with `run`, and writes
`/output/answers.json`.
