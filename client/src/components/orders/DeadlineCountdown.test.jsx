import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import DeadlineCountdown from './DeadlineCountdown.jsx';
import { formatDeadline } from '../../utils/dates.js';

describe('DeadlineCountdown (QA-40)', () => {
  it('renders a future deadline without crashing (used on every pending/funded/delivered order)', () => {
    const inTwoDays = new Date(Date.now() + 2 * 24 * 3600 * 1000 + 60_000).toISOString();
    render(<DeadlineCountdown deadline={inTwoDays} label="Ship-by deadline" />);
    expect(screen.getByText('Ship-by deadline:')).toBeInTheDocument();
    expect(screen.getByText(/^in 2d/)).toBeInTheDocument();
  });

  it('shows the expired label for a past deadline', () => {
    render(<DeadlineCountdown deadline={new Date(Date.now() - 1000).toISOString()} expiredLabel="Deadline passed" />);
    expect(screen.getByText('Deadline passed')).toBeInTheDocument();
  });

  it('formatDeadline accepts epoch milliseconds or a Date for "now"', () => {
    const now = new Date('2026-01-01T00:00:00Z');
    const target = '2026-01-01T03:30:00Z';
    expect(formatDeadline(target, now)).toMatch(/^in 3h 30m/);
    expect(formatDeadline(target, now.getTime())).toMatch(/^in 3h 30m/);
  });
});
