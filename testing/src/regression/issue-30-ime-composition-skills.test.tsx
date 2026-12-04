// @vitest-environment jsdom
/**
 * Regression test for Audit Issue #30:
 * Confirming an active IME composition with Enter (KeyboardEvent.isComposing === true)
 * must not trigger addSkill() and commit an unrequested skill fragment.
 *
 * Scope: FP-CAN-1, FP-MATCH-1.
 * Target file: frontend/src/components/SkillsField.tsx
 */
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/react';
import SkillsField from '../../../frontend/src/components/SkillsField';

afterEach(() => {
  cleanup();
});

describe('Audit Issue #30: SkillsField ignores Enter while IME composition is active', () => {
  it('(FP-CAN-1, FP-MATCH-1): Enter with isComposing=true does not add a partial skill chip or clear the input', () => {
    const onChange = vi.fn();
    const { getByLabelText } = render(
      <SkillsField skills={[]} onChange={onChange} label="Technical skills" />,
    );

    const input = getByLabelText('Technical skills') as HTMLInputElement;
    fireEvent.change(input, { target: { value: '机器学习' } });

    const composingEnter = new KeyboardEvent('keydown', {
      key: 'Enter',
      isComposing: true,
      bubbles: true,
      cancelable: true,
    });
    input.dispatchEvent(composingEnter);

    expect(onChange).not.toHaveBeenCalled();
    expect(input.value).toBe('机器学习');
  });
});
