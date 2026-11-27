"""The live-stream limit is said in words in WebKit."""

import time

#: The Activity window, which holds a live stream while it is open.
ACTIVITY = "nx-window[name=activity]"

#: How many more tabs the test opens beside the desk, each with Activity open.
TABS = 4

#: How long a new tab's desk takes to start and connect its stream, in seconds.
START_SECONDS = 1

#: How long a window may take to open, and the note to be written, in
#: milliseconds.
WAIT_MS = 10_000

#: Whether the Activity window is open.
ACTIVITY_OPEN = "(activity) => document.querySelector(activity).hidden === false"

#: Whether the Activity window's note says something.
NOTE_WRITTEN = "() => document.getElementById('activity-note').innerText !== ''"


def test_the_fifth_stream_says_too_many(desk):
    """One source holds at most four streams. The fifth gets the catalog sentence.

    The tabs are pages of the desk's own context, so they share what the desk
    remembers, as tabs of one browser do.
    """
    address = desk.url
    last = desk
    for index in range(TABS):
        last = desk.context.new_page()
        last.goto(address)
        time.sleep(START_SECONDS)
        if index == TABS - 1:
            last.evaluate("(activity) => document.querySelector(activity).close()", ACTIVITY)
        last.evaluate("(activity) => document.querySelector(activity).open()", ACTIVITY)
        last.wait_for_function(ACTIVITY_OPEN, arg=ACTIVITY, timeout=WAIT_MS)
    last.wait_for_function(NOTE_WRITTEN, timeout=WAIT_MS)
    note = last.inner_text("#activity-note")
    assert "This machine is already sending as many live readings as it can." in note
