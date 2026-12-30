# TwoPhase

TLC reached 76 states and 207 steps. The chart draws 10 states and 16 arrows.
The chart does not draw 74 steps that stay in one chart state.

## TCConsistent breaks
The shortest path has 5 steps:
0. Manager init, r1 working, r2 working
1. RMChooseToAbort(r2): Manager init, r1 working, r2 aborted
2. RMPrepare(r1): Manager init, r1 prepared, r2 aborted
3. TMRcvPrepared(r1): Manager init, r1 prepared, r2 aborted
4. TMCommit: Manager done, r1 prepared, r2 aborted
5. RMRcvCommitMsg(r1): Manager done, r1 committed, r2 aborted

## Rules that hold
TPTypeOK, NoDeadlock
