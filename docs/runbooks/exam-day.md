# Runbook — exam day

> **Stub.** The authoritative version is §14.1 of the development plan. This
> file becomes the operational copy — the one someone reads at 08:40 on the
> morning of the exam — and is filled in as each phase makes its steps real.

## T−24 h

- [ ] Exam is `published`; publish gate green; test cases validated (P2-05)
- [ ] Lab network policy and Chrome policies live on the exam machines — spot-check three
- [ ] Last night's backup verified; disk headroom ≥ 3× expected exam data
- [ ] Judge workers scaled for the cohort; pools pre-warmed; 5-session synthetic exam run
- [ ] No deploy scheduled. **Freeze window: no deploys within 48 h of an exam, ever.**
- [ ] Paper fallback printed

## T−30 min

- [ ] Grafana open: queue depth, pool availability, WS connections, error rate
- [ ] Two staff hold the invigilator role and know the pause/extend buttons
- [ ] Rules page URL on the projector

## T−0

- [ ] Students log in and run pre-flight. Usual blockers: a second monitor, or a browser needing an update
- [ ] Lecturer announces start; students click **Start Exam**
- [ ] Watch the grid. Investigate red tiles **by talking to the student**, never by remote action alone
- [ ] Log every intervention with a reason

## Incidents

| Situation                   | Response                                                                                   |
| --------------------------- | ------------------------------------------------------------------------------------------ |
| One student frozen unfairly | Unfreeze, then extend that student by the lost time                                        |
| Room-wide problem           | `POST /exams/:id/pause`, announce, fix, resume — every clock is preserved                  |
| Judge saturated             | Scale workers; if impossible, announce that Run is queued and extend the room by the delay |
| Total platform failure      | Paper fallback; export drafts from the last server snapshots and grade from them           |

## T+0

- [ ] All sessions closed; feature-extraction jobs finished
- [ ] Export results CSV and reports
- [ ] Hand the flagged list to the lecturer **with the review guidance sheet**

## The standing rule

No section of the Session Activity Report changes a grade by itself. Every
flagged session is reviewed by a human who can open the replay and see for
themselves.
