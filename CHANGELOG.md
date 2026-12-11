# Studyscape patch notes

What's new in each version of the Studyscape desktop app. The newest version is at the top.
Every GitHub release shows its notes from this file, and so does the "Update available" box in the app.

<!-- To add notes for the next version: add a "## vX.Y.Z · date" section at the top, then run .\release.ps1 -->

## v1.0.3 · Dec 11, 2026

**Multiple goals per class**
- Each class, research and General now has its own list of goals, one per row, so you don't have to cram several goals into one box.
- There's always an empty "Add a goal…" row at the bottom, and a new one appears as soon as you type.
- Press **Enter** to jump to the next row. **Backspace** in an empty row deletes it.
- The ↻ chips for last week's unfinished goals each fill their own row.
- Goals you already wrote are split into rows automatically, and nothing is lost.

**Patch notes**
- This list! Each release now comes with notes on what changed, and the update box shows them before you install.

## v1.0.2 · Dec 9, 2026

**Phone sync keeps the same address**
- Connecting phone sync again (on a new install or another computer) now reuses your existing Studyscape calendar instead of making a new one.
- Your iPhone calendar address stays the same, so there's nothing to change on your phone.

## v1.0.1 · Dec 9, 2026

**Windows notifications**
- Reminders now pop up as real Windows notifications with the Studyscape name and icon, and they stay in the notification center.
- This covers deadline, exam, event, research, study block and class reminders, the morning digest, and the "block ended, did you finish it?" check-in.
- **Settings → Reminders → 🔔 Allow pop-ups** sends a test notification and tells you if Windows has notifications turned off for Studyscape.
- Studyscape needs to be running for reminders (minimized is fine).

## v1.0.0 · Dec 9, 2026

**First desktop app**
- Studyscape installs as a normal Windows program with its own window, icon and Start menu entry.
- It updates itself: when a new version is out, it asks "Update available, install?" when you open it. Your planner stays as it is.
- Your planner is stored by the app, separate from Chrome, so clearing your browser can't wipe it. Move your data over once with Settings → Data → Export backup / Import.

**Everything the web version could do**, including:
- A study planner that spreads work over your free time before each due date, with breaks and long breaks.
- An end-of-block check-in: Finished it / Worked on it, not done / Didn't get to it.
- ⏩ **Push ahead** for events and study blocks (1h by default, or 15m to Tomorrow, or an exact time).
- 🔄 **Switch** a study block to other work, with the rest re-planned.
- Exams and quizzes as dates you study toward, where each finished block counts toward the total.
- Weeks that run Sunday to Saturday, weekly goals per class, and ↻ repeat for last week's unfinished goals.
- A Today list grouped into Due today, Study, Classes, Research, Events and Life.
- Popups that stay on screen for blocks near the end of the day.
- The 🎓/🏠 Right now button, the load meter, the school-vs-life balance bar and burnout warnings.
- Reminders, the morning digest, phone calendar sync, syllabus quick-add, End term and backups.
