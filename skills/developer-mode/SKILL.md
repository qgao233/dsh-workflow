---
name: dsh-workflow-blueprint
description: Use inside DSH Workflow developer-mode sessions to agree a project blueprint with the user, write it with the confirm_project_blueprint tool, and record approval resources with provide_approval_resources.
---

# DSH Workflow 蓝图与评审约定

## 何时使用

在本会话属于工作流「对话节点」或「审批节点」时使用本约定。

## 蓝图（对话节点）

1. 先与用户澄清需求，再从预设给出的**模板库**或**端选项池**中提出方案：
   - 完整模板：`source: "template"` + `templateId`（如 `web-react-fastify-pg`）；
   - 端选项池组合：`source: "composed"` + `ends`（每项含 `id` / `role` / `framework`，来自允许的端选项）。
2. 不得引入预设之外的框架或端；`source: "custom"` 当前不启用。
3. 与用户确认方案后调用 `confirm_project_blueprint`：
   - **未获用户明确确认**：只传 `blueprint`（可带 `changeNote`），工具会记为 `pending_confirmation`，等待用户在工作台点击「确认蓝图」；
   - **用户已明确回复确认**：传 `confirmation: { kind: "user-reply", evidence: "<用户确认原文摘要>" }`，工具校验后冻结并生成 `frozen` 版本。
4. 冻结后用户仍可要求修改：再次调用 `confirm_project_blueprint` 提交新方案，会生成 `revision + 1` 的待确认版本，确认后生效；未确认前仍使用上一冻结版本。
5. 调用后用工具返回的 JSON（`ok` / `status` / `revision` / `errors`）如实向用户说明结果；`errors` 非空时按提示修正后重试。

## 资源要求（审批节点）

- 当审批节点要求提供配置/资源时，优先引导用户在审批节点工作台填写；用户已在对话中给出时，可调用 `provide_approval_resources` 写入。
- `secret` / `secret-ref` 类字段**只接受密钥引用**（例如 `vault://...` 或环境变量名），绝不写入明文密钥。
- 只能写入要求清单中的 `key`；返回的 `missing` 列出仍缺失的必填项。

## 评审（审批节点预审）

- 评审输出必须是一个 JSON 对象：`{ "verdict": "pass" | "revise", "summary": "...", "issues": [...], "missingResources": [...] }`；
- 必填资源缺失时 `verdict` 必须为 `revise` 并列入 `missingResources`；
- 收到返工反馈后按意见逐条修改，并说明改动，再等待重新提交评审。
