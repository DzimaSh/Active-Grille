# Active Grille roadmap

[Issue #2](https://github.com/DzimaSh/Active-Grille/issues/2) · [Store research](store.md)

On launch, a driver should be able to tell what is known about both shutters and
whether there are active faults. Target BMW MGU iDrive 7 with the DME8FF_R
profile first. Deliver one screen at a time with an installable package.
Record bench and vehicle results separately.

## 1. Shutter status · version 0.5.0

Open the summary immediately. A grille diagram on the left identifies the two
sections. Each row on the right includes position, evidence and active faults.
Count system faults once. There are no interactive controls on this screen.

| Evidence | Display |
| --- | --- |
| One valid upper travel limit | Open or closed, confirmed by a limit switch |
| Both limits active | Conflict, with no inferred position |
| Only one direction increased in recent complete counter samples | Explicitly labeled estimate over the interval |
| Both directions increased | Position changed, final position unknown |
| Lower command only | Unknown position with a separate command label |
| Missing, timed out or stale readings | Explain the missing evidence and keep the healthy channel visible |
| Fault memory unavailable | Unknown count. A successful empty response gives zero |
| Unsupported profile | Actual index. Stop before any profile-specific request |

Check the [Live Data index map](https://github.com/cauliflowermossgrape/idrive7-apps/blob/main/apps/live_data/builtin/sgbd_index.json),
[DME field catalog](https://github.com/emdzej/ediabasx-docs-sgbd/blob/main/docs/sgbd/dme8ff_r.md#L31631)
and [AKKS and PKKS bits](https://github.com/emdzej/ediabasx-docs-sgbd/blob/main/docs/sgbd/dme8ff_r.md#L3015-L3026).
A catalog entry alone cannot establish that a specific car supplies the value.

### Vehicle acceptance

- [ ] Update Active Grille from 0.4.6 via Store. Check for one launcher entry and open it while parked.
- [ ] Record MGU version, rendering mode, DME index, field availability and
      update times. Exclude VINs and raw logs.
- [ ] Compare both sections against independent observations without commanding
      movement. Mark unverifiable cases as such. Check the effect of response delays.
- [ ] Compare fault counts with an independent DME read. Run diagnostic apps one at a time.
- [ ] Complete the [display checks](store.md#display-checks) including BACK and reopening.
- [ ] Record results in the issue and review readiness for screen 2.

## 2. Fault explanations and detailed state · after vehicle validation

Open the selected section or system faults. Show the six-digit code, explanation,
affected section, active or stored status and read time. Include available angles,
steps, commands, counters and per-field failures with identifiers. Keep values
whose section is unverified at system level. The page remains available offline.
BACK restores focus. Test touch and controller operation during live updates.
Fault clearing is out of scope.

## 3. Actuator tests · separate safety review

Select one drive. Check compatibility, fresh stationary speed, ignition and
engine-off evidence. Require an explicit confirmation with a warning. Before
implementation, define cancellation on loss of communication or focus, motion,
timeout and unconfirmed stop. Block starts when any prerequisite is unknown.
Bench-test cancellation and late events before any vehicle test. The status
and details pages must never initiate movement.
