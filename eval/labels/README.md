# Hand labels (PLAN.md M5)

Label each thread **before** analysing it in the extension.

## For each thread

1. Read the title and skim the thread. Write the claim being debated in
   `claims.csv`, as one sentence people could support or reject.
2. In the thread's own `.csv`, fill two columns for every comment:
   - `target`: `parent` if the comment argues for or against the comment it
     replies to; otherwise `claim` if it argues for or against the claim;
     otherwise `none`. For a top-level comment the parent is the claim, so use
     `claim` or `none`.
   - `relation`: `support` or `attack`, judged against that target. `none` when
     the target is `none`.
3. In `claims.csv`, give the verdict on how the debate stands, not on whether the
   claim is true: `supported`, `rejected`, `contested` or `not enough debate`.

Judge the direction of each argument, not whether you agree with it. Jokes,
thanks and side topics are `none`.
