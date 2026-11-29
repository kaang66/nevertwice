#!/bin/zsh
# Einmalig: heutigen Stand von main als frisches öffentliches Repo kaang66/nevertwice anlegen.
# Das bisherige private Repo (volle Historie) heißt danach kaang66/nevertwice-privat und bleibt privat.
set -euo pipefail
QUELLE=~/bbh-arbio
ZIEL=$(mktemp -d)/nevertwice
# Interne Notizen (Auftrag an Claude, Event-Notizen mit Codes und Kontakten, Bauplan) gehören nicht ins öffentliche Repo.
WEG=(AUFTRAG.md hackathon-dashboard.md PLAN.md uebersicht)

cd $QUELLE
[ -z "$(git status --porcelain --untracked-files=no)" ] || { echo "main hat ungespeicherte Änderungen, erst committen"; exit 1; }
npm test >/dev/null 2>&1 || { echo "Tests nicht grün"; exit 1; }

mkdir -p $ZIEL
git archive HEAD | tar -x -C $ZIEL
cd $ZIEL
rm -rf $WEG
# Erlaubt sind nur die erfundenen WLAN-Passwörter in Arbios öffentlichen Testdaten.
gitleaks dir . --no-banner --redact --exit-code 0 --report-format json --report-path ../leaks.json 2>/dev/null
FREMD=$(python3 -I -c "import json,sys; print(sum(f['File'] != 'daten/arbio/units.json' for f in json.load(open(sys.argv[1]))))" ../leaks.json)
[ "$FREMD" = 0 ] || { echo "gitleaks: $FREMD Treffer außerhalb der Arbio-Testdaten, abgebrochen"; exit 1; }
[ "${TROCKEN:-}" = 1 ] && { echo "Trocken ok: $(git -C $QUELLE rev-parse --short HEAD), $(find . -type f | wc -l | tr -d ' ') Dateien in $ZIEL"; exit 0; }

git init -q -b main
git add -A
git commit -q -m "NeverTwice: Arbio-Track, Big Berlin Hack 2026"

gh repo view kaang66/nevertwice-privat >/dev/null 2>&1 || gh repo rename nevertwice-privat -R kaang66/nevertwice --yes
gh repo create kaang66/nevertwice --public --description "NeverTwice: jede Panne nur einmal von Hand lösen. Arbio-Track, Big Berlin Hack 2026." --source . --remote origin --push
cd $QUELLE && git remote set-url origin https://github.com/kaang66/nevertwice-privat.git
echo "Fertig: https://github.com/kaang66/nevertwice (öffentlich), privat: kaang66/nevertwice-privat"
