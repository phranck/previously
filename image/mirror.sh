#!/bin/bash
#
# Puts images onto previous.li's mirror, and takes old releases' images off
# it, over SFTP with lftp.
#
#   image/mirror.sh put FOLDER FILE
#   image/mirror.sh prune FOLDER [KEEP...]
#
# FOLDER is a release's folder below the site, as `os_list.py folder` names
# it. `put` writes FILE into it, under a temporary name first and renamed once
# it is whole, so the address never serves half an image. `prune` removes
# every release folder beside FOLDER that is neither FOLDER nor one of KEEP,
# which are folder names such as v1.13.0. Only names of that shape are ever
# removed, and nothing outside the folder that holds them, so the systems the
# bare metal version fetches and its own cards stay where they are.
#
# Reads the SFTP address, user and password from NEXTFILES_FTP_URL,
# NEXTFILES_FTP_USER and NEXTFILES_FTP_PASSWORD, and accepts only the host keys
# in KNOWN_HOSTS, which is previous.li's own .github/known_hosts, so the
# password goes to no other server.

set -euo pipefail

# The webspace's folder that previous.li serves as its site.
SITE=website
# What a release's folder is called.
RELEASE_FOLDER='^v[0-9]+\.[0-9]+\.[0-9]+$'
# What a file is called while it is being written.
PARTIAL=.partial

: "${NEXTFILES_FTP_URL:?}" "${NEXTFILES_FTP_USER:?}" "${NEXTFILES_FTP_PASSWORD:?}" "${KNOWN_HOSTS:?}"

install -D -m 600 "$KNOWN_HOSTS" ~/.ssh/known_hosts

sftp() {
	LFTP_PASSWORD="$NEXTFILES_FTP_PASSWORD" lftp --env-password \
		-u "$NEXTFILES_FTP_USER" "$NEXTFILES_FTP_URL" -e "
		set cmd:fail-exit yes;
		set sftp:auto-confirm no;
		set sftp:connect-program 'ssh -a -x -o StrictHostKeyChecking=yes';
		$1
		quit
	"
}

case "${1:-}" in
put)
	folder=$2
	file=$3
	name=$(basename "$file")
	target="$SITE/$folder"
	sftp "mkdir -p -f '$target'; put '$file' -o '$target/$name$PARTIAL'; mv '$target/$name$PARTIAL' '$target/$name';"
	;;
prune)
	parent=$(dirname "$2")
	current=$(basename "$2")
	shift 2
	set -- "$current" "$@"
	listed=$(sftp "cls -1 '$SITE/$parent/'" || true)
	removal=""
	for entry in $listed; do
		name=$(basename "$entry")
		if ! [[ $name =~ $RELEASE_FOLDER ]]; then
			continue
		fi
		keep=false
		for kept in "$@"; do
			if [ "$name" = "$kept" ]; then
				keep=true
			fi
		done
		if ! $keep; then
			echo "Removing $parent/$name"
			removal="$removal rm -r -f '$SITE/$parent/$name';"
		fi
	done
	if [ -n "$removal" ]; then
		sftp "$removal"
	fi
	;;
*)
	echo "usage: $0 put FOLDER FILE | prune FOLDER [KEEP...]" >&2
	exit 2
	;;
esac
