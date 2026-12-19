# V1.2 pilot decision — 2026-12-19

**No-go for a live pilot.** Local [execution](TEST_EXECUTION_REPORT.md) shows 72/74 passing after targeted reruns. A high pass rate does not resolve incorrect real reporting or establish release readiness on a single build.

1. **Blocker:** exclude simulated orders from real dish, guest and table metrics (R44/R76). Repeat case 38 and verify export, mixed allocation and reversal behavior.
2. **Voice:** resolve the confirmed article-free English order rejection (R09/R11/R13), repeat 44–45 and validate speech, mute and fallback on physical devices before enabling voice.
3. **Release evidence:** rerun all 74 on one stable candidate, one worker, with no emulator reloads. Obtain independent security/rules and integration results for that revision, physical phone/tablet and screen reader sign-off, and reporting reconciliation. Use the [manual checklist](MANUAL_QA_CHECKLIST.md).

Positive evidence: independent food release, course-specific drink release, allergy holds, duplicate/conflicting payment actions, station recovery/revocation, and two-diner mixed settlement through clearing and reopening. Limits: callable-level coverage is not full cross-device UI coverage; chat replies are simulated, no live providers or real transactions were used, and responsive samples do not certify accessibility.
