# Results, 2026-12-20

12 tasks x 3 run(s), up to 3 tries each, live SambaCloud prices.

**Best: gpt-oss-120b, reasoning medium, 36/36 solved at $0.0007 and 3.4s per task. The split (GLM-5.3 plans, Flash codes) solved 35/36 against 36/36 for GLM-5.3 alone, 1.3x more expensive and 3.7x slower.**

| Setup | Solved | First try | Median time | Cost / solved | Total cost | Output tokens | Lines of code | Decode tok/s |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| GLM-5.3 | 36/36 (100%) | 75% | 4.8s | $0.0064 | $0.231 | 22,038 | 39 | 108 |
| gpt-oss-120b, reasoning high | 23/36 (64%) | 44% | 39.0s | $0.021 | $0.493 | 828,759 | 45 | 723 |
| gpt-oss-120b, reasoning medium | 36/36 (100%) | 83% | 3.4s | $0.0007 | $0.025 | 37,848 | 42 | 735 |
| M3.1-Flash | 36/36 (100%) | 94% | 9.0s | $0.0025 | $0.090 | 71,061 | 49 | 186 |
| GLM-5.3 plans, Flash codes | 35/36 (97%) | 83% | 17.7s | $0.0083 | $0.289 | 136,431 | 54 | 188 |
| gemma-4 plans, Flash codes | 36/36 (100%) | 81% | 12.1s | $0.0078 | $0.281 | 224,298 | 53 | 185 |
