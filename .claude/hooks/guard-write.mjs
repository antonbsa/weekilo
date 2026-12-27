// PreToolUse guard for Edit/Write/NotebookEdit: keeps tracked-file edits out of the main checkout.
import { relative } from "node:path"
import { fileURLToPath } from "node:url"
import { decide, readHookInput } from "./hook-io.mjs"
import { mainCheckoutOf } from "./main-checkout.mjs"

const { tool_input: input = {} } = readHookInput()
const file = input.file_path ?? input.notebook_path
if (!file) process.exit(0)

const root = mainCheckoutOf(
  file,
  fileURLToPath(new URL("../..", import.meta.url)),
)
if (root) {
  decide(
    "deny",
    `${relative(root, file)} is in a checkout on \`main\`. Create a worktree first (\`git worktree add -b <branch-name> .agents/worktrees/<branch-name> origin/main\`), then edit the file there.`,
  )
}
