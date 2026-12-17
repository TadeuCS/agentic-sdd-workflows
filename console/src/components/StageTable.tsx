import type { Stage } from '../api/types.ts';
import { StatusBadge } from './StatusBadge.tsx';

export function StageTable({ stages }: { stages: Stage[] }) {
  return (
    <div className="table-wrap" tabIndex={0} role="region" aria-label="Tabela de etapas">
      <table>
        <caption className="sr-only">Etapas do run</caption>
        <thead>
          <tr>
            <th scope="col">Etapa</th>
            <th scope="col">Estado</th>
            <th scope="col">Agente</th>
            <th scope="col">Tentativa</th>
            <th scope="col">Aprovação humana</th>
            <th scope="col">Artefatos</th>
          </tr>
        </thead>
        <tbody>
          {stages.map((stage) => (
            <tr key={stage.name}>
              <th scope="row">{stage.name}</th>
              <td><StatusBadge status={stage.status} /></td>
              <td>{stage.agent}</td>
              <td>{stage.attempt}</td>
              <td>{stage.requiresApproval ? 'Sim' : 'Não'}</td>
              <td>{stage.artifacts.length > 0 ? stage.artifacts.join(', ') : '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
