import type { Stage } from '../api/types.ts';
import { statusLabel } from '../labels.ts';

// Grade em "serpentina": 3 nós na primeira linha (esq. -> dir.) e 3 na segunda (dir. -> esq.).
const W = 100;
const H = 60;
const COLUMNS = [10, 130, 250];
const ROWS = [14, 110];

function position(index: number): { x: number; y: number } {
  const row = Math.floor(index / 3);
  const col = index % 3;
  return { x: COLUMNS[row === 0 ? col : 2 - col] as number, y: ROWS[row] as number };
}

export function PipelineGraph({ stages }: { stages: Stage[] }) {
  const description = stages.map((s) => `${s.name} ${statusLabel(s.status).toLowerCase()}`).join(', ');
  return (
    <svg className="pipeline" viewBox="0 0 360 184" role="img" aria-label={`Pipeline SDD: ${description}`}>
      {stages.slice(1).map((stage, i) => {
        const from = position(i);
        const to = position(i + 1);
        return <line key={stage.name} className="pipeline__link" x1={from.x + W / 2} y1={from.y + H / 2} x2={to.x + W / 2} y2={to.y + H / 2} />;
      })}
      {stages.map((stage, i) => {
        const { x, y } = position(i);
        return (
          <g key={stage.name} data-stage={stage.name} data-status={stage.status} className={`pipeline__node pipeline__node--${stage.status}`} transform={`translate(${x} ${y})`}>
            <rect width={W} height={H} rx={10} />
            <text className="pipeline__name" x={W / 2} y={24} textAnchor="middle">{stage.name}</text>
            <text className="pipeline__status" x={W / 2} y={43} textAnchor="middle">{statusLabel(stage.status)}</text>
            {stage.attempt > 1 && <text className="pipeline__attempt" x={W / 2} y={H + 13} textAnchor="middle">{`tentativa ${stage.attempt}`}</text>}
          </g>
        );
      })}
    </svg>
  );
}
