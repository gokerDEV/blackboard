import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

interface RegistryTarget {
  ecosystem: 'coss' | 'shadcn' | 'spectrum';
  title: string;
  description: string;
  dependencies: string[];
  registryDependencies?: string[];
  componentPath: string;
}

const hookSource = readFileSync('registry/shared/use-blackboard.ts', 'utf8');

const targets: RegistryTarget[] = [
  {
    ecosystem: 'coss',
    title: 'blackboard (coss ui)',
    description:
      'Real-time collaborative meeting whiteboard with linear operation log, live cursors, and replay scrubber styled for coss ui (Base UI + Tailwind CSS).',
    dependencies: ['@goker/blackboard'],
    componentPath: 'registry/coss/blackboard.tsx',
  },
  {
    ecosystem: 'shadcn',
    title: 'blackboard (shadcn/ui)',
    description:
      'Real-time collaborative meeting whiteboard with linear operation log, live cursors, and replay scrubber styled for shadcn/ui (Base UI + Tailwind CSS).',
    dependencies: ['@goker/blackboard'],
    registryDependencies: ['button'],
    componentPath: 'registry/shadcn/blackboard.tsx',
  },
  {
    ecosystem: 'spectrum',
    title: 'blackboard (React Spectrum 2)',
    description:
      'Real-time collaborative meeting whiteboard with linear operation log, live cursors, and replay scrubber built with Adobe React Spectrum 2 (@react-spectrum/s2).',
    dependencies: ['@goker/blackboard', '@react-spectrum/s2'],
    componentPath: 'registry/spectrum/blackboard.tsx',
  },
];

const outRoots = ['r', ...(existsSync('dist-demo') ? ['dist-demo/r'] : [])];

for (const root of outRoots) {
  mkdirSync(root, { recursive: true });
  const indexItems: Array<{ name: string; type: string; title: string; description: string; url: string }> = [];

  for (const t of targets) {
    const dir = join(root, t.ecosystem);
    mkdirSync(dir, { recursive: true });
    const compSource = readFileSync(t.componentPath, 'utf8');

    const item = {
      $schema: 'https://ui.shadcn.com/schema/registry-item.json',
      name: 'blackboard',
      type: 'registry:component',
      title: t.title,
      description: t.description,
      author: 'goker <https://goker.dev>',
      homepage: 'https://ui.goker.dev',
      dependencies: t.dependencies,
      ...(t.registryDependencies ? { registryDependencies: t.registryDependencies } : {}),
      files: [
        {
          path: 'hooks/use-blackboard.ts',
          target: 'hooks/use-blackboard.ts',
          type: 'registry:hook',
          content: hookSource,
        },
        {
          path: 'components/blackboard.tsx',
          target: 'components/blackboard.tsx',
          type: 'registry:component',
          content: compSource,
        },
      ],
    };

    writeFileSync(join(dir, 'blackboard.json'), JSON.stringify(item, null, 2) + '\n');
    indexItems.push({
      name: `${t.ecosystem}/blackboard`,
      type: 'registry:component',
      title: t.title,
      description: t.description,
      url: `https://ui.goker.dev/r/${t.ecosystem}/blackboard.json`,
    });
  }

  writeFileSync(
    join(root, 'registry.json'),
    JSON.stringify(
      {
        $schema: 'https://ui.shadcn.com/schema/registry.json',
        name: 'ui.goker.dev — blackboard',
        homepage: 'https://ui.goker.dev',
        items: indexItems,
      },
      null,
      2
    ) + '\n'
  );
}

console.log(`Generated static registry JSON files in ${outRoots.join('/ and ')}/.`);
