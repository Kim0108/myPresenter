#!/usr/bin/env python3
"""Send a release to winget: a pull request at microsoft/winget-pkgs with the three files of github-installer.sh.

  tools/package/winget.py <folder of github-installer.sh> [--wait HOURS] [--check]

Every stable release goes there once its page on GitHub is public. --wait gives that page time to come. --check sends
nothing and says what it would send. A version that winget has, or that has a pull request, is not sent a second time.
The account of `gh` sends it, from a public copy of winget-pkgs that is made here when there is none.
"""
import argparse
import base64
import json
from pathlib import Path
import subprocess
import sys
import time
from urllib.request import urlopen

import jsonschema
import yaml

OURS, THEIRS, ID = 'blackshrub/myPresenter', 'microsoft/winget-pkgs', 'myPresenter.myPresenter'
PLACE = f'manifests/{ID[0].lower()}/' + ID.replace('.', '/')
SCHEMA = 'https://raw.githubusercontent.com/microsoft/winget-cli/master/schemas/JSON/manifests/v{1}/manifest.{0}.{1}.json'
ROOT = Path(__file__).resolve().parents[2]


def stop(text):
    sys.exit(f'winget: {text}')


def run(*command, text=None):
    return subprocess.run(command, input=text, text=True, capture_output=True)


def api(path, method='GET', **body):
    """The answer of GitHub, or None when there is no such thing."""
    command = ['gh', 'api', '-X', method, path] + (['--input', '-'] if body else [])
    for attempt in range(4):
        done = run(*command, text=json.dumps(body) if body else None)
        if not done.returncode:
            return json.loads(done.stdout) if done.stdout.strip() else {}
        if method == 'GET' and 'HTTP 404' in done.stderr:
            return None
        if 'HTTP 4' in done.stderr:
            break
        time.sleep(5 * attempt)
    stop(f'{method} {path}: {done.stderr.strip()[:400]}')


def read(folder):
    """The files as bytes, the version, and the installer entry. Each file follows the schema of Microsoft."""
    files = {path.name: path.read_bytes() for path in sorted((folder / 'winget').glob('*.yaml'))}
    if set(files) != {f'{ID}.yaml', f'{ID}.installer.yaml', f'{ID}.locale.en-US.yaml'}:
        stop(f'not the three files of {ID}: {", ".join(files) or "none"}')
    fields = {name: yaml.load(data, yaml.BaseLoader) for name, data in files.items()}
    for name, field in fields.items():
        with urlopen(SCHEMA.format(field['ManifestType'], field['ManifestVersion']), timeout=30) as answer:
            jsonschema.validate(field, json.load(answer))
    versions = {(field['PackageIdentifier'], field['PackageVersion']) for field in fields.values()}
    if len(versions) != 1 or next(iter(versions))[0] != ID:
        stop(f'the files are not of one package and version: {versions}')
    return files, next(iter(versions))[1], fields[f'{ID}.installer.yaml']['Installers'][0]


def public(version, installer, hours):
    """The page of the release is public and holds exactly the installer that the files name."""
    until = time.time() + hours * 3600
    while True:
        page = api(f'repos/{OURS}/releases/tags/v{version}') or {}
        found = [asset for asset in page.get('assets', []) if asset['browser_download_url'] == installer['InstallerUrl']]
        if found and not page['draft'] and not page['prerelease']:
            break
        if time.time() > until:
            stop(f'no public release v{version} with {installer["InstallerUrl"]}')
        time.sleep(60)
    if found[0]['digest'] != 'sha256:' + installer['InstallerSha256'].lower():
        stop(f'the installer on GitHub is another file: {found[0]["digest"]}')


def requests(*search):
    done = run('gh', 'pr', 'list', '--repo', THEIRS, '--json', 'url,state,author,title', *search)
    return json.loads(done.stdout) if not done.returncode else stop(done.stderr.strip()[:400])


def branch(me, name, files, version, message):
    """A branch in our copy, with one commit that adds the files to the newest state of winget-pkgs."""
    fork = f'repos/{me}/{THEIRS.split("/")[1]}'
    copy = api(fork)
    if copy is None:
        api(f'repos/{THEIRS}/forks', 'POST', default_branch_only=True)
        deadline = time.monotonic() + 300
        while not api(f'{fork}/git/ref/heads/master'):
            if time.monotonic() >= deadline:
                stop(f'{fork} has no master branch after five minutes. Check the fork before retrying.')
            time.sleep(3)
    elif not copy['fork'] or copy['parent']['full_name'] != THEIRS:
        stop(f'{fork} is not a copy of {THEIRS}')
    else:
        api(f'{fork}/merge-upstream', 'POST', branch='master')
    who = {key: run('git', '-C', str(ROOT), 'config', f'user.{key}').stdout.strip() for key in ('name', 'email')}
    if not who['email'].endswith('@users.noreply.github.com'):
        stop('git here has a private address: set user.email to the noreply address of GitHub')
    base = api(f'{fork}/git/ref/heads/master')['object']['sha']
    tree = [dict(path=f'{PLACE}/{version}/{file}', mode='100644', type='blob', sha=api(
        f'{fork}/git/blobs', 'POST', content=base64.b64encode(data).decode(), encoding='base64')['sha'])
        for file, data in files.items()]
    top = api(f'{fork}/git/commits/{base}')['tree']['sha']
    tree = api(f'{fork}/git/trees', 'POST', base_tree=top, tree=tree)['sha']
    commit = api(f'{fork}/git/commits', 'POST', message=message, tree=tree, parents=[base], author=who, committer=who)['sha']
    if api(f'{fork}/git/ref/heads/{name}'):  # left by a try that ended before its pull request
        api(f'{fork}/git/refs/heads/{name}', 'PATCH', sha=commit, force=True)
    else:
        api(f'{fork}/git/refs', 'POST', ref=f'refs/heads/{name}', sha=commit)
    changed = {(file['status'], file['filename']) for file in api(f'{fork}/compare/{base}...{commit}')['files']}
    if changed != {('added', f'{PLACE}/{version}/{file}') for file in files}:
        stop(f'the branch changes other files: {changed}')


def text(version, kind):
    return f'''## 📖 Description

{kind}: `{ID}` version {version}.

myPresenter is free and open source presentation software for churches (GPL-3.0). I maintain the project: https://github.com/{OURS}

- The installer is the file of our GitHub release: https://github.com/{OURS}/releases/tag/v{version}
- Our release test on Windows runs this installer with `--silent`, updates from the version before it, starts the program and uninstalls it. A release becomes public after all of that passed.

## ✅ Checklist

- [x] Signed the [Contributor License Agreement](https://cla.opensource.microsoft.com)
- [ ] Linked to an issue (if applicable)

## 📦 Manifest Checklist

- [x] Checked that there aren't other open [pull requests](https://github.com/microsoft/winget-pkgs/pulls) for the same manifest update/change
- [x] This PR only modifies one (1) manifest
- [ ] Validated manifest locally with `winget validate --manifest <path>`
- [ ] Tested manifest locally with `winget install --manifest <path>`
- [x] Manifest conforms to the [1.28 schema](https://github.com/microsoft/winget-pkgs/tree/master/doc/manifest/schema/1.28.0)

The computer that builds our releases has no winget. The three files were checked against the JSON schemas of 1.28.0 instead, and the installer itself as described above.
'''


def main():
    options = argparse.ArgumentParser()
    options.add_argument('folder', type=Path)
    options.add_argument('--wait', type=float, default=0, metavar='HOURS')
    options.add_argument('--check', action='store_true')
    options = options.parse_args()
    files, version, installer = read(options.folder)
    public(version, installer, options.wait)
    if api(f'repos/{THEIRS}/contents/{PLACE}/{version}'):
        return print(f'{version} is in winget already')
    name, me = f'mypresenter-{version}', api('user')['login']
    for request in requests('--state', 'all', '--head', name) + requests('--state', 'all', '--search', f'"{ID}" in:title'):
        if not request['title'].endswith(f' {version}'):
            continue
        if request['state'] == 'CLOSED':
            stop(f'refused before, read why: {request["url"]}')
        return print(f'{version} was sent already: {request["url"]}')
    kind = 'New version' if api(f'repos/{THEIRS}/contents/{PLACE}') else 'New package'
    title = f'{kind}: {ID} version {version}'
    if options.check:
        return print(f'would send "{title}"')
    branch(me, name, files, version, title)
    done = run('gh', 'pr', 'create', '--repo', THEIRS, '--base', 'master', '--head', f'{me}:{name}', '--title', title,
               '--body', text(version, kind))
    print(done.stdout.strip() if not done.returncode else stop(done.stderr.strip()[:400]))


if __name__ == '__main__':
    main()
