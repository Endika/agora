#!/usr/bin/env bash
# Comma-separated logic files a PR must leave without surviving mutants: every changed
# source file plus the source file behind every changed test, kept to the LOGIC list.
# Components, context, i18n, wiring and what only talks to the canvas or the viewport are
# covered by behaviour tests instead.
set -euo pipefail
base="$1"
LOGIC='^src/(domain|application)/'
LOGIC+='|^src/infrastructure/(identity|sync|network)/'
LOGIC+='|^src/infrastructure/images/(SupabaseProposalImages|compressImage|publicUrl|sniffImageType)\.ts$'
LOGIC+='|^src/infrastructure/persistence/(BoardStore|CachingBoardRepository|IdbBoardStore|InMemoryBoardRepository|SupabaseBoardRepository|schemas)\.ts$'
LOGIC+='|^src/presentation/(drafts|errorMessage|routing|theme|useAction)\.ts$'
LOGIC+='|^src/presentation/utils/'
LOGIC+='|^src/presentation/components/.*/[a-z][A-Za-z]*\.ts$'
# A deleted test counts too: removing it can leave its source with surviving mutants.
git diff --name-only --diff-filter=AMRD "$base"...HEAD -- src tests |
  while read -r f; do
    case "$f" in
      tests/*.test.ts | tests/*.test.tsx)
        stem="src/${f#tests/}"
        stem="${stem%.test.ts*}"
        # Board.restore.test.ts belongs to Board.ts: drop dotted parts until a source exists.
        while :; do
          src=""
          for ext in .ts .tsx; do [ -f "$stem$ext" ] && src="$stem$ext"; done
          if [ -n "$src" ]; then echo "$src"; break; fi
          case "$(basename "$stem")" in *.*) stem="${stem%.*}" ;; *) break ;; esac
        done
        ;;
      *) [ -f "$f" ] && echo "$f" ;;
    esac
  done |
  grep -E '\.ts$' | grep -vE '\.d\.ts$' | grep -E "$LOGIC" |
  sort -u | paste -sd, - || true
