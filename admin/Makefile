# One way to do each thing, so none of it lives in anybody's memory.
#
# The service itself uses the standard library and nothing else, so it starts
# on a machine with no network and inside the package build. Checking it needs
# what requirements-check.in names, which is not on the Pi: `make lock`
# resolves it into requirements-check.txt with the hash of every file, `make
# venv` installs exactly that into `.venv`, and `PYTHON=.venv/bin/python3`
# points the checks at it.
#
# The interface the service serves is the submodule previously-admin at the
# root of this repository, pinned to a tag. Its own repository builds it and
# checks it, so nothing here does; tests/test_interface_contract.py holds the
# tag to this service.

PYTHON ?= python3
# The Python the Pi runs, as ../.python-version names it for every machine
# that checks this.
PYTHON_VERSION := $(shell cat ../.python-version)
# How pytest reports, `-q` by default. `PYTEST_FLAGS="-v --durations=5"` names
# every test and times the five slowest.
PYTEST_FLAGS ?= -q
# How many processes pytest-xdist runs the tests in at once: one per core of
# the computer (macOS's sysctl, Linux's nproc, or 1) unless the command line
# says otherwise. PRVSLY_JOBS=1 runs one test at a time.
PRVSLY_JOBS ?= $(shell sysctl -n hw.ncpu 2>/dev/null || nproc 2>/dev/null || echo 1)

.PHONY: help lock venv python-version run test browser lint check clean

help:
	@echo 'lock     resolve requirements-check.in into requirements-check.txt, with hashes'
	@echo 'venv     make .venv from the Python the Pi runs, with what the checks need'
	@echo 'run      start the service in the foreground'
	@echo 'test     run the test suite'
	@echo 'browser  run what only a browser can show, in headless WebKit'
	@echo 'lint     flake8 on the service, its tests and the image tools'
	@echo 'check    lint and test, which is what a commit needs'

# Every package the checks need, what each of them needs in turn, and the hash
# of each of their files, for every platform the checks may run on and for the
# Python the Pi runs. Needs uv (`brew install uv`), and only here: `make venv`
# installs from what this writes with pip alone.
lock:
	uv pip compile --quiet --universal --generate-hashes --python-version $(PYTHON_VERSION) \
		--custom-compile-command 'make -C admin lock' --output-file requirements-check.txt requirements-check.in

# pip refuses any file whose hash requirements-check.txt does not hold, and
# installs nothing the file does not name.
venv:
	python$(PYTHON_VERSION) -m venv --clear .venv
	.venv/bin/pip install --quiet --require-hashes --no-deps -r requirements-check.txt

# Code that needs a newer Python than the Pi's passes every check run under
# that newer one and fails on the Pi, so the checks refuse to start under any
# other.
python-version:
	@$(PYTHON) -c 'import sys; have = "%d.%d" % sys.version_info[:2]; sys.exit(have != "$(PYTHON_VERSION)" and "$(PYTHON) is Python " + have + ", and the checks need $(PYTHON_VERSION): make venv")'

run:
	$(PYTHON) -m previously

test: python-version
	$(PYTHON) -m pytest tests -n $(PRVSLY_JOBS) $(PYTEST_FLAGS)

# What only a browser laying the page out can show, such as a scroller's knob
# against what there is to scroll, and what a key pressed reaches. Playwright's
# WebKit, the engine Safari uses, headless, so no window comes up, against the
# real service in a temporary home. The first line fetches the WebKit build
# the installed Playwright drives into Playwright's cache in the home
# directory, and does nothing where it is there already. Not part of `check`,
# because it drives a browser. Run it when the kit's behavior changes.
browser: python-version
	$(PYTHON) -m playwright install webkit
	$(PYTHON) -m pytest browser -q

lint: python-version
	$(PYTHON) -m flake8 previously tests browser measuring packaging/boot_screen.py ../image

check: lint test

clean:
	find . -name __pycache__ -type d -prune -exec rm -rf {} +
	rm -rf .pytest_cache
