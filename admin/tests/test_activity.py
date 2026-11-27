"""The readings a live monitor draws, which are all differences.

Every figure in `activity.py` is what has changed since the last reading, so
these tests hand it two `/proc` directories in turn and check what it makes of
the pair. The counters below are the kernel's own shape: a `cpu` line whose
fields are user, nice, system, idle, iowait and the rest, in that order.
"""

import os

import pytest

from previously import activity, emulator, hardware, pi


@pytest.fixture(autouse=True)
def forget():
    """Each test starts where a service that has just come up starts."""
    activity.forget()
    yield
    activity.forget()


def proc(monkeypatch, tmp_path, cores):
    """A `/proc` of this test's own.

    @param monkeypatch - What points the module at it, so the real one is back
      the moment the test ends.
    @param tmp_path - Where to build it.
    @param cores - One (busy, idle) pair per core, in ticks.
    @returns The directory.
    """
    stat = ["cpu  0 0 0 0 0 0 0 0 0 0"]
    for number, (busy, idle) in enumerate(cores):
        # user, nice, system, idle, iowait, and four more the kernel writes.
        stat.append("cpu%d %d 0 0 %d 0 0 0 0 0"
                    % (number, busy, idle))
    (tmp_path / "stat").write_text("\n".join(stat) + "\n", encoding="utf-8")

    monkeypatch.setattr(activity, "STAT", tmp_path / "stat")
    monkeypatch.setattr(activity, "PROCESSES", tmp_path)
    return tmp_path


def a_process(tmp_path, pid, name, ticks=0, started_at=0, pages=0):
    """One process in that `/proc`, in the shape the kernel writes."""
    where = tmp_path / str(pid)
    where.mkdir(exist_ok=True)
    (where / "comm").write_text(name + "\n", encoding="utf-8")
    # The name is in brackets, and everything this reads is counted from the
    # closing one. utime and stime are the twelfth and thirteenth fields after
    # it, and starttime the twentieth.
    after = ["0"] * 30
    after[activity.UTIME_FIELD] = str(ticks)
    after[activity.STIME_FIELD] = "0"
    after[activity.STARTTIME_FIELD] = str(started_at)
    (where / "stat").write_text("%d (%s) S %s\n" % (pid, name, " ".join(after)),
                                encoding="utf-8")
    (where / "statm").write_text("0 %d 0 0 0 0 0\n" % pages, encoding="utf-8")
    return where


def test_the_first_reading_has_nothing_to_compare_against(monkeypatch, tmp_path):
    """A counter is a total since the board started, so one reading says
    nothing about now. Saying None beats drawing a bar from a figure about
    last Tuesday."""
    proc(monkeypatch, tmp_path, [(100, 900), (200, 800)])

    assert activity.readings()["cores"] is None


def test_a_core_that_was_busy_half_the_time_reads_fifty(monkeypatch, tmp_path):
    proc(monkeypatch, tmp_path, [(100, 900)])
    activity.readings()
    proc(monkeypatch, tmp_path, [(150, 950)])

    assert activity.readings()["cores"] == [50.0]


def test_every_core_is_measured_on_its_own(monkeypatch, tmp_path):
    """One bar per core is the whole point: a machine with one core pinned and
    three idle is a different machine from one at a quarter everywhere."""
    proc(monkeypatch, tmp_path, [(0, 1000), (0, 1000), (0, 1000), (0, 1000)])
    activity.readings()
    proc(monkeypatch, tmp_path, [(100, 1000), (0, 1100), (0, 1100), (0, 1100)])

    assert activity.readings()["cores"] == [100.0, 0.0, 0.0, 0.0]


def test_two_readings_at_the_same_moment_are_not_a_division_by_zero(monkeypatch, tmp_path):
    """Two browsers asking together, or a machine whose counters have not
    moved. Nothing has happened, which is 0 rather than a failure."""
    proc(monkeypatch, tmp_path, [(100, 900)])
    activity.readings()

    assert activity.readings()["cores"] == [0.0]


def test_a_sample_left_long_ago_is_not_compared_against(monkeypatch, tmp_path):
    """Activity Monitor asks only while its window is open. Opened again after
    an hour, a difference against the sample the last window left would be the
    average of that hour, drawn as what the board is doing now."""
    proc(monkeypatch, tmp_path, [(100, 900)])
    activity.readings()
    when, cores = activity._SHARED.last_cores
    activity._SHARED.last_cores = (when - activity.COMPARABLE_FOR_SECONDS - 1, cores)
    proc(monkeypatch, tmp_path, [(150, 950)])

    assert activity.readings()["cores"] is None
    # And the answer after that compares against this one, as it should.
    proc(monkeypatch, tmp_path, [(200, 1000)])
    assert activity.readings()["cores"] == [50.0]


def test_every_stream_measures_against_its_own_last_sample(monkeypatch, tmp_path):
    """Two windows open at once each keep their own window of time, so one
    reading in between does not shorten the other's."""
    proc(monkeypatch, tmp_path, [(100, 900)])
    first, second = activity.Sampler(), activity.Sampler()
    first.readings()
    proc(monkeypatch, tmp_path, [(200, 900)])
    second.readings()
    proc(monkeypatch, tmp_path, [(200, 1000)])

    # Busy for half of what passed since the first one looked, and idle for
    # all of what passed since the second did.
    assert first.readings()["cores"] == [50.0]
    assert second.readings()["cores"] == [0.0]


def test_the_cores_are_measured_apart_from_the_rest(monkeypatch, tmp_path):
    """A stream sends the cores more often than the rest, so asking for the
    rest must not move the sample the cores are measured against."""
    sampler = activity.Sampler()
    proc(monkeypatch, tmp_path, [(100, 900)])
    sampler.cores()
    proc(monkeypatch, tmp_path, [(150, 950)])
    sampler.rest()
    proc(monkeypatch, tmp_path, [(200, 1000)])

    assert sampler.cores() == [50.0]
    assert "cores" not in sampler.rest()


def test_a_core_that_appears_keeps_the_shape_of_the_answer(monkeypatch, tmp_path):
    """A core coming out of a sleep state has no figure of its own yet. The
    window keeps one bar per core rather than changing shape underneath
    somebody."""
    proc(monkeypatch, tmp_path, [(100, 900)])
    activity.readings()
    proc(monkeypatch, tmp_path, [(150, 950), (10, 90)])

    assert activity.readings()["cores"] == [50.0, 0.0]


def test_a_proc_that_cannot_be_read_answers_nothing(monkeypatch, tmp_path):
    proc(monkeypatch, tmp_path, [(100, 900)])
    activity.readings()
    monkeypatch.setattr(activity, "STAT", tmp_path / "gone")

    assert activity.readings()["cores"] is None


#: How many ticks one sample of the load covers in these tests, which is the
#: same for every core: a fully busy core spends all of them busy.
TICKS_PER_SAMPLE = 500


def busy_for(monkeypatch, tmp_path, seconds, busy_cores, cores=4):
    """Samples the load every LOAD_SAMPLE_SECONDS for a while, out of a
    `/proc/stat` of this test's own in which some cores are fully busy.

    @param seconds - How long, in seconds, as a multiple of the sample.
    @param busy_cores - How many of the cores are busy all of the time.
    @param cores - How many cores the board has.
    """
    samples = int(seconds / activity.LOAD_SAMPLE_SECONDS)
    for sample in range(samples + 1):
        ticks = sample * TICKS_PER_SAMPLE
        proc(monkeypatch, tmp_path,
             [(ticks, 0) if core < busy_cores else (0, ticks) for core in range(cores)])
        activity.sample_the_load(sample * activity.LOAD_SAMPLE_SECONDS)


def test_one_core_fully_busy_reads_about_one(monkeypatch, tmp_path):
    """The figure is the cores' busy shares added up, as the kernel's admin
    reports it, so the emulator keeping one core of four busy reads about 1.0
    rather than a quarter."""
    busy_for(monkeypatch, tmp_path, 15 * 60, busy_cores=1)

    load = activity.readings()["load"]

    assert load["one"] == pytest.approx(1.0, abs=0.01)
    assert load["cores"] == 4


def test_the_three_figures_follow_a_change_at_their_own_pace(monkeypatch, tmp_path):
    """A minute of one busy core is the one-minute figure's own time constant,
    so it reads 1 - 1/e of it, and the slower two read less."""
    busy_for(monkeypatch, tmp_path, 60, busy_cores=1)

    load = activity.readings()["load"]

    assert load["one"] == pytest.approx(0.632, abs=0.001)
    assert load["five"] == pytest.approx(0.181, abs=0.001)
    assert load["fifteen"] == pytest.approx(0.064, abs=0.001)


def test_the_load_is_nothing_before_the_cores_were_read(monkeypatch, tmp_path):
    """No sample, no figure. Zero would say the board is idle, which nobody
    has looked at yet."""
    proc(monkeypatch, tmp_path, [(0, 1)])
    monkeypatch.setattr(activity, "STAT", tmp_path / "gone")
    activity.sample_the_load(0)

    assert activity.readings()["load"] is None


def test_the_emulator_is_found_by_its_own_name(monkeypatch, tmp_path):
    proc(monkeypatch, tmp_path, [(0, 1)])
    a_process(tmp_path, 41, "cage")
    a_process(tmp_path, 42, emulator.PROCESS, ticks=0, pages=1024)
    activity.readings()
    a_process(tmp_path, 42, emulator.PROCESS,
              ticks=activity.TICKS_PER_SECOND, pages=1024)

    reading = activity.readings()["emulator"]

    assert reading["memory_mb"] == 1024 * os.sysconf("SC_PAGE_SIZE") // (1024 * 1024)
    assert reading["cpu_percent"] is not None


def test_a_machine_with_no_emulator_says_so(monkeypatch, tmp_path):
    proc(monkeypatch, tmp_path, [(0, 1)])
    a_process(tmp_path, 41, "cage")

    assert activity.readings()["emulator"] is None


def test_a_machine_with_no_emulator_is_not_searched_every_second(monkeypatch, tmp_path):
    """Finding it means a read per process, which on a Pi 5 is 5.6 ms against
    the 0.07 ms everything else here comes to. A machine whose emulator is off
    stays off for minutes, so looking every few seconds is soon enough."""
    proc(monkeypatch, tmp_path, [(0, 1)])
    for number in range(50):
        a_process(tmp_path, 100 + number, "systemd")

    looked_at = []
    asking = activity._named

    def counted(pid):
        looked_at.append(pid)
        return asking(pid)

    monkeypatch.setattr(activity, "_named", counted)

    activity.readings()
    first = len(looked_at)
    activity.readings()

    assert first >= 50, "it never looked at all"
    assert len(looked_at) == first


def test_a_process_number_that_now_belongs_to_something_else_is_dropped(monkeypatch, tmp_path):
    """A number is reused the moment a process ends, and this one is kept
    between readings so the scan does not run at every one. What makes that
    safe is asking the process what it calls itself."""
    proc(monkeypatch, tmp_path, [(0, 1)])
    a_process(tmp_path, 42, emulator.PROCESS)
    activity.readings()
    a_process(tmp_path, 42, "systemd-udevd")

    assert activity.readings()["emulator"] is None


def test_every_reading_is_answered_even_where_none_can_be_had(monkeypatch, tmp_path):
    """The window draws what it has and leaves the rest empty, the way the
    Raspberry Pi window does."""
    proc(monkeypatch, tmp_path, [])
    monkeypatch.setattr(activity, "STAT", tmp_path / "gone")

    assert set(activity.readings()) == {"model", "board", "cores", "load", "memory", "emulator"}


def test_the_board_is_named_as_the_raspberry_pi_window_names_it(monkeypatch, tmp_path):
    """The window shows the board's picture with its model under it, as the
    Raspberry Pi window does, and both read the two from the one place."""
    proc(monkeypatch, tmp_path, [(0, 1)])
    (tmp_path / "model").write_bytes(b"Raspberry Pi 5 Model B Rev 1.1\x00")
    (tmp_path / "compatible").write_bytes(b"raspberrypi,5-model-b\x00brcm,bcm2712\x00")
    monkeypatch.setattr(hardware, "MODEL", tmp_path / "model")
    monkeypatch.setattr(hardware, "COMPATIBLE", tmp_path / "compatible")

    for answer in (activity.readings(), pi.readings()):
        assert answer["model"] == "Raspberry Pi 5 Model B Rev 1.1"
        assert answer["board"] == "pi5"
