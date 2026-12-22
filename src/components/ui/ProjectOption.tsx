import type { CSSProperties } from 'react';
import type { Project } from '../../types/models';

export function ProjectOption({ project }: { project: Pick<Project, 'id' | 'name' | 'color'> }) {
  return (
    <option className="project-choice" value={project.id} style={{ '--choice-color': project.color } as CSSProperties}>
      {project.name}
    </option>
  );
}
