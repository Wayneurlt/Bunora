/**
 * Bunora look: a soft grey canvas with white cards (16 px corners, see
 * .bunora-card in main.css), 8 px controls and a single azure accent.
 */
export default defineAppConfig({
  ui: {
    colors: {
      primary: 'azure',
      secondary: 'saffron',
      neutral: 'slate',
    },
    button: {
      slots: { base: 'rounded-lg' },
      defaultVariants: { size: 'md' },
    },
    card: {
      slots: {
        root: 'bunora-card ring-0 divide-y divide-default',
        header: 'p-5 sm:px-6',
        body: 'p-5 sm:p-6',
        footer: 'p-5 sm:px-6',
      },
    },
    input: { slots: { base: 'rounded-lg' } },
    select: { slots: { base: 'rounded-lg', content: 'rounded-lg' } },
    selectMenu: { slots: { base: 'rounded-lg', content: 'rounded-lg' } },
    textarea: { slots: { base: 'rounded-lg' } },
    badge: { slots: { base: 'rounded-md' } },
    modal: { slots: { content: 'rounded-2xl', header: 'px-6 py-5', body: 'p-6', footer: 'px-6 py-4' } },
    slideover: { slots: { content: 'sm:rounded-l-2xl' } },
    dropdownMenu: { slots: { content: 'rounded-xl p-1', item: 'rounded-md' } },
    alert: { slots: { root: 'rounded-lg' } },
    tabs: { slots: { list: 'rounded-xl', trigger: 'rounded-lg', indicator: 'rounded-lg' } },
    pagination: { slots: { first: 'rounded-lg', prev: 'rounded-lg', next: 'rounded-lg', last: 'rounded-lg', item: 'rounded-lg' } },
  },
});
