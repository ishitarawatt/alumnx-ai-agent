import { tokens, usd } from "@/lib/format";
import { STAGE_LABELS, type MessageUsage } from "@/lib/types";

/** Token and cost breakdown for one reply, stage by stage. */
export function UsageTable({ usage }: { usage: MessageUsage }) {
  return (
    <table className="usage">
      <thead>
        <tr><th>Step</th><th>In</th><th>Out</th><th>Cost</th></tr>
      </thead>
      <tbody>
        {usage.stages.map((s, i) => (
          <tr key={i}>
            <td>{STAGE_LABELS[s.stage]}<small>{s.model} · {(s.latencyMs / 1000).toFixed(1)}s</small></td>
            <td>{tokens(s.inputTokens)}</td>
            <td>{tokens(s.outputTokens)}</td>
            <td>{s.costUsd === null ? "No price" : usd(s.costUsd)}</td>
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr><td>Total</td><td>{tokens(usage.inputTokens)}</td><td>{tokens(usage.outputTokens)}</td><td>{usd(usage.costUsd)}</td></tr>
      </tfoot>
    </table>
  );
}
