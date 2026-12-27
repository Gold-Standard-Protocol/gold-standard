import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import NotFoundPage from './NotFoundPage';

const at = (path: string) =>
	render(
		<MemoryRouter initialEntries={[path]}>
			<NotFoundPage />
		</MemoryRouter>
	);
const robots = () => document.head.querySelector('meta[name="robots"]')?.getAttribute('content');

describe('NotFoundPage', () => {
	it('names the address that has no page and links to the pages there are', () => {
		at('/borow');
		expect(screen.getByRole('heading', { level: 1, name: 'Page not found' })).toBeTruthy();
		expect(screen.getByText('/borow')).toBeTruthy();
		expect(screen.getByRole('link', { name: 'Borrow' }).getAttribute('href')).toBe('/vault');
		expect(document.title).toBe('Page not found · Gold Standard');
	});

	it('keeps the address out of search results while it is shown, and only then', () => {
		const { unmount } = at('/nothing');
		expect(robots()).toBe('noindex');
		unmount();
		expect(robots()).toBeUndefined();
	});
});
