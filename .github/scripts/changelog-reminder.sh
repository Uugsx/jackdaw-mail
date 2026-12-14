#!/usr/bin/env bash
# Предупреждает, если код программы изменён, а записи в списке изменений нет.
# Аргумент: коммит, с которым сравнивать (база PR). Проверку не роняет.
set -uo pipefail

base="$1"
list="app/logic/WhatsNew/changes.json"

git fetch --quiet --depth=1 origin "$base" 2>/dev/null || true
if ! files="$(git diff --name-only "$base" HEAD)"; then
  echo "::warning::Не удалось сравнить с базой PR, список изменений не проверен"
  exit 0
fi

# Тесты, документация и сборочные скрипты пользователю не видны
code="$(grep -E '^(app|lib|desktop)/' <<<"$files" | grep -vE '^app/(test|build)/|^desktop/scripts/|\.md$')"

if [ -n "$code" ] && ! grep -qxF "$list" <<<"$files"; then
  echo "::warning file=$list::Код программы изменён, а записи в $list нет. Если изменение заметно пользователю, добавьте пару строк (правила в AGENTS.md)."
else
  echo "Список изменений: замечаний нет"
fi
