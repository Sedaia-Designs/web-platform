import { describe, expect, it } from 'vitest';
import { projectCrumb } from './crumbs';

describe('projectCrumb', () => {
    it('reads a slug as words', () => {
        expect(projectCrumb('sakura-character-rig')).toBe(
            'Sakura Character Rig',
        );
        expect(projectCrumb('blender-development')).toBe('Blender Development');
    });

    it('falls back without a slug', () => {
        expect(projectCrumb(undefined)).toBe('Project');
    });
});
