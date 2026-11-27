# One way to do each thing, so none of it lives in anybody's memory.
#
# The service itself uses the standard library and nothing else, so it starts
# on a machine with no network and inside the package build. Checking it needs
# what requirements-check.in names, which is not on the Pi: `make lock`
# resolves it into requirements-check.txt with the hash of every file, `make
# venv` installs exactly that into `.venv`, and `PYTHON=.venv/bin/python3`
# points the checks at it.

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
OXLINT ?= node_modules/.bin/oxlint
TSC ?= node_modules/.bin/tsc

.PHONY: help lock venv python-version run test test-dom browser lint lint-service lint-interface types check kit web clean

help:
	@echo 'lock     resolve requirements-check.in into requirements-check.txt, with hashes'
	@echo 'venv     make .venv from the Python the Pi runs, with what the checks need'
	@echo 'run      start the service in the foreground'
	@echo 'test     run the test suite: the service, and the kit and the page against a DOM'
	@echo 'browser  run what only a browser can show, in headless WebKit'
	@echo 'lint     check both halves: flake8 on the service, oxlint and tsc on the interface'
	@echo 'check    lint and test, which is what a commit needs'
	@echo 'kit      put interface/nextstep.css and interface/nextstep.js back together'
	@echo 'web      build what the browser gets, out of interface/'

# The kit is generated from ../design/kit/, one source per component, into the
# interface beside everything else it is built from. Edit a component there and
# run this, then `make web`; the test suite fails when either has drifted.
kit:
	$(PYTHON) ../design/build.py

# What ships: one script, one stylesheet, a markup with no comments in it and a
# catalog for each language the script does not carry, out of interface/.
# Needs node and the esbuild package-lock.json pins, which `npm ci` puts into
# node_modules. The Pi never does, because what this writes is committed.
web:
	$(PYTHON) build_web.py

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

test: python-version test-dom
	$(PYTHON) -m pytest tests -n $(PRVSLY_JOBS) $(PYTEST_FLAGS)

# The kit's elements and the page's own modules, run in Node against happy-dom
# with the kit's own stylesheet on the page. What a part does to the markup it
# is given, and what the page does with an answer, without a browser anybody
# has to drive. `npm install` puts happy-dom here.
test-dom:
	node --test tests/kit/*.test.js tests/page/*.test.js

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

lint: lint-service lint-interface types

lint-service: python-version
	$(PYTHON) -m flake8 previously tests browser measuring build_web.py ../image

# The other half of this repository, which flake8 cannot see, by the rules in
# .oxlintrc.json. `no-undef` is what matters most, because the interface is
# modules: a name that is not imported bundles without a word and fails when
# somebody presses the thing that needs it. A warning fails it as well, so a
# rule turned down to one is still a rule. `npm install` puts Oxlint here.
lint-interface:
	$(OXLINT) --deny-warnings interface tests/kit tests/page

# And what the documentation comments say, read as types. The interface stays
# JavaScript: this compiles nothing and writes nothing, it only reads what is
# already written down beside each function and holds the code to it, the
# kit's included, under the strict rules.
types:
	$(TSC) -p tsconfig.json

check: lint test

clean:
	find . -name __pycache__ -type d -prune -exec rm -rf {} +
	rm -rf .pytest_cache
