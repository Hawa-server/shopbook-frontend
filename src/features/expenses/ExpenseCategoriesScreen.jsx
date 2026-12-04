// Expense categories (FE10; owner and manager, api.md expenseCategory.upsert): every category the shop has,
// with Rename, and Hide / Show again. A hidden one isn't offered any more, but past expenses keep its name;
// nothing is ever deleted. Categories are added the first time one is used (Add expense), by anyone.
// When two phones added the same name offline, the server saves both and warns: "You already have a category
// with this name" (both stay usable; hide one). A category not sent yet can't be changed until it is (the
// change needs the version the server gave it).

import { useState } from 'react';
import { useT } from '../../i18n/t.js';
import { useAuth } from '../../auth/AuthProvider.jsx';
import { SYNC_STATE } from '../../sync/records.js';
import { useExpenseData } from './expenseData.js';
import { editCategory } from './expenseActions.js';
import { findCategoryByName, tidyName } from './expenseRules.js';
import Screen from '../../components/Screen.jsx';
import Button from '../../components/Button.jsx';
import Banner from '../../components/Banner.jsx';
import Field from '../../components/Field.jsx';
import Sheet from '../../components/Sheet.jsx';
import StatusChip from '../../components/StatusChip.jsx';
import EmptyState from '../../components/EmptyState.jsx';

export default function ExpenseCategoriesScreen() {
  const { t } = useT();
  const { openBusiness } = useAuth();
  const data = useExpenseData(openBusiness?.id);
  const [renaming, setRenaming] = useState(null);
  const [name, setName] = useState('');
  const [error, setError] = useState(null);
  if (!data) return <Screen title={t('expense.cat.title')} back />;

  async function rename() {
    const clean = tidyName(name);
    if (!clean || clean.length > 60) return setError(t('expense.cat.nameError'));
    const same = findCategoryByName(data.categories.filter((c) => c.id !== renaming.id), clean);
    if (same) return setError(t('expense.cat.duplicate'));
    if (clean !== renaming.name) await editCategory(openBusiness.id, renaming, { name: clean });
    setRenaming(null);
  }

  return (
    <Screen title={t('expense.cat.title')} back>
      {data.categories.length === 0 && <EmptyState icon="calendar" message={t('expense.cat.none')} />}
      <ul className="flex flex-col gap-2">
        {data.categories.map((c) => {
          const unsent = c.syncState === SYNC_STATE.PENDING || c.version == null;
          const hidden = c.isActive === false;
          return (
            <li key={c.id} className="flex flex-col gap-2 rounded-card bg-paper px-4 py-3">
              <div className="flex items-baseline justify-between gap-3">
                <span className={`text-item font-semibold ${hidden ? 'text-muted' : ''}`}>{c.name}</span>
                <span className="flex flex-wrap gap-1.5">
                  {hidden && <StatusChip kind="low" label={t('expense.cat.hidden')} />}
                  {unsent && <StatusChip kind="pending" label={t('sync.notSentYet')} />}
                  {c.syncState === SYNC_STATE.NOT_ACCEPTED && <StatusChip kind="attention" label={t('attention.notAccepted')} />}
                </span>
              </div>
              {data.duplicateNames.has(c.id) && <Banner tone="info">{t('expense.cat.duplicate')}</Banner>}
              {unsent ? (
                <p className="text-secondary text-muted">{t('expense.cat.notSent')}</p>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  <Button variant="secondary" size="sm" onClick={() => { setRenaming(c); setName(c.name); setError(null); }}>{t('expense.cat.rename')}</Button>
                  <Button variant="secondary" size="sm" onClick={() => editCategory(openBusiness.id, c, { isActive: hidden })}>{t(hidden ? 'expense.cat.show' : 'expense.cat.hide')}</Button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {renaming && (
        <Sheet open title={t('expense.cat.rename')} onClose={() => setRenaming(null)} footer={<Button full onClick={rename}>{t('common.save')}</Button>}>
          <Field label={t('expense.cat.name')} value={name} onChange={(e) => { setName(e.target.value); setError(null); }} error={error} maxLength={60} autoComplete="off" />
        </Sheet>
      )}
    </Screen>
  );
}
