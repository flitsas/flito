# .flitai: agentes, skills, comandos y reglas de este proyecto

Lo que pongas aquí lo usan todos los clientes de IA (Claude Code, Codex,
Cursor, Antigravity...) cuando trabajan en este repo. Se escribe una sola vez,
en un formato común, y agentbus lo enlaza en las carpetas de cada cliente
(.claude/, .cursor/...) al abrirlo. Esos enlaces no se suben: agentbus los
apunta en .git/info/exclude.

| Carpeta   | Contenido |
|-----------|-----------|
| skills/   | <nombre>/SKILL.md (+ scripts y material) |
| agents/   | <nombre>.md: subagentes con frontmatter name, description y tools |
| commands/ | <nombre>.md: comandos /nombre |
| rules/    | <nombre>.md: reglas del proyecto, siempre activas |

Lo que sirve en cualquier proyecto va en la biblioteca del equipo, no aquí.
Las instrucciones generales del repo siguen en AGENTS.md / CLAUDE.md.
Después de cambiar algo: `agentbus project sync` (o vuelve a abrir el cliente).
