# Changelog

## 0.1.0
- First version. Test Bench window for the GM: run all automated self-tests, start guided scenarios, see the last result per module version.
- Step panel: Pass, Fail, Note, Check, Reset step, Skip, End scenario, Keep setup. Fail and Note send a report to usedtp Logger.
- Test scenes, actors and chat cards are tagged. `TestBench.isTest(document)` tells other modules to leave them alone.
