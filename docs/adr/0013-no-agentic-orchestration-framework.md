# 0013 No LangGraph or agentic orchestration framework
Status: superseded by 0016 (its "no framework" and "no runtime tool selection inside the DAG" stand)
Decision: The pipeline is a deterministic DAG of typed Stages and Providers with file-based, content-addressed resume. LangGraph and similar frameworks were evaluated and rejected.
Why: Every step's inputs and outputs are known ahead of time; there is no runtime tool selection or reasoning loop. A framework would replace the Provider/Stage type contracts with its own, and replace content-addressed artifact resume with graph-state replay — strictly worse for a 40-minute render you need to resume after a crash.
Consequence: The one legitimate agentic pattern — outline, then chapter, then critique, then revise — lives INSIDE the script provider as a plain loop with structured output, roughly 80 lines. If a step needs runtime decision-making, it is still a Provider with a loop inside it. Do not re-litigate.
