import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Modal } from '../Modal';
import { SuggestionInput } from '../SuggestionInput';

describe('Dropdowns in dialogs', () => {
  it('lets Escape dismiss the picker before the containing dialog', () => {
    const close = vi.fn();
    render(<Modal isOpen title="New task" onClose={close}>
      <select aria-label="Project"><option>Project A</option></select>
      <SuggestionInput suggestions={['Accounts']} />
    </Modal>);
    fireEvent.keyDown(screen.getByRole('option'), { key: 'Escape' });
    const input = screen.getByRole('combobox', { name: '' });
    fireEvent.focus(input);
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(close).not.toHaveBeenCalled();
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(close).toHaveBeenCalledOnce();
  });

  it('accepts pointer, keyboard and free text values in the original form field', async () => {
    const user = userEvent.setup();
    const submit = vi.fn();
    render(<form aria-label="Task" onSubmit={submit}>
      <label>Module<SuggestionInput name="module" suggestions={['Accounts', 'API', 'Payments']} /></label>
    </form>);
    const input = screen.getByRole('combobox', { name: 'Module' });
    await user.type(input, 'ap');
    expect(screen.getAllByRole('option')).toHaveLength(1);
    await user.keyboard('{ArrowDown}{Enter}');
    expect(input).toHaveValue('API');
    expect(submit).not.toHaveBeenCalled();
    await user.clear(input);
    await user.click(screen.getByRole('option', { name: 'Accounts' }));
    expect(input).toHaveValue('Accounts');
    await user.clear(input);
    await user.type(input, 'New module');
    expect(new FormData(screen.getByRole<HTMLFormElement>('form')).get('module')).toBe('New module');
  });
});
