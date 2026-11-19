import { FormEvent, useMemo, useState } from 'react';
import { PhoneCall, Plus, Search, UserPlus } from 'lucide-react';
import { CustomerRecord } from '../types/pos';

interface CustomersPanelProps {
  customers: CustomerRecord[];
  onSaveCustomer: (c: { name: string; phone: string; lastAddress: string }) => void;
  onPickupForDelivery: (customer: CustomerRecord) => void;
}

export function CustomersPanel({
  customers,
  onSaveCustomer,
  onPickupForDelivery,
}: CustomersPanelProps) {
  const [search, setSearch] = useState('');
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newAddress, setNewAddress] = useState('');

  const filteredCustomers = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return customers;
    return customers.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        c.lastAddress.toLowerCase().includes(q)
    );
  }, [customers, search]);

  const handleAddCustomer = (e: FormEvent) => {
    e.preventDefault();
    if (!newPhone.trim()) return;
    onSaveCustomer({
      name: newName.trim() || 'Customer',
      phone: newPhone.trim(),
      lastAddress: newAddress.trim(),
    });
    setNewName('');
    setNewPhone('');
    setNewAddress('');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 dark:border-zinc-800 pb-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-[-0.02em] text-slate-900 dark:text-zinc-50">
            Saved Customers Directory
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-zinc-400">
            Customer phone numbers and delivery addresses remain saved even after Night Close. Pick up any repeat customer in one click to start a delivery order.
          </p>
        </div>
        <div className="font-mono text-xs text-slate-500 dark:text-zinc-400 tabular-nums">
          {customers.length} saved customers
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1.35fr_1fr]">
        <section className="surface-card p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-[15px] font-semibold text-slate-900 dark:text-zinc-100">
              Customer Lookup &amp; Delivery Pickup
            </h2>
            <div className="relative w-full sm:w-64">
              <Search
                className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400"
                strokeWidth={1.75}
              />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search phone or name..."
                className="input-clean pl-9 py-1.5"
              />
            </div>
          </div>

          <div className="space-y-2.5 max-h-[540px] overflow-y-auto pr-1">
            {filteredCustomers.map((cust) => (
              <div
                key={cust.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-950/60 p-4"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="font-display text-sm font-semibold text-slate-900 dark:text-zinc-100">
                      {cust.name}
                    </span>
                    <span className="font-mono text-xs text-slate-500 dark:text-zinc-400">
                      · {cust.phone}
                    </span>
                  </div>
                  <div className="mt-1 text-xs text-slate-600 dark:text-zinc-400 truncate">
                    {cust.lastAddress || 'No saved address'}
                  </div>
                  <div className="mt-1 font-mono text-[11px] text-slate-400 dark:text-zinc-500 tabular-nums">
                    {cust.totalOrders} orders
                    {cust.lastOrderAt ? ` · Last: ${cust.lastOrderAt}` : ''}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => onPickupForDelivery(cust)}
                  className="btn-primary btn-sm"
                >
                  <PhoneCall className="h-3.5 w-3.5" strokeWidth={1.75} />
                  <span>Pickup for Delivery</span>
                </button>
              </div>
            ))}
          </div>
        </section>

        <section className="surface-card p-6 space-y-4 h-fit">
          <div className="flex items-center gap-2 border-b border-slate-100 dark:border-zinc-800 pb-3">
            <UserPlus className="h-4 w-4 text-[#c8172c]" strokeWidth={1.75} />
            <h2 className="text-[15px] font-semibold text-slate-900 dark:text-zinc-100">
              Add / Update Customer
            </h2>
          </div>

          <form onSubmit={handleAddCustomer} className="space-y-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-zinc-400 mb-1">
                Phone Number
              </label>
              <input
                type="tel"
                value={newPhone}
                onChange={(e) => setNewPhone(e.target.value)}
                placeholder="0318..."
                className="input-clean font-mono text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-zinc-400 mb-1">
                Customer Name
              </label>
              <input
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Full name"
                className="input-clean text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-zinc-400 mb-1">
                Saved Delivery Address
              </label>
              <textarea
                rows={3}
                value={newAddress}
                onChange={(e) => setNewAddress(e.target.value)}
                placeholder="Street, colony, landmark..."
                className="input-clean text-xs"
              />
            </div>
            <button type="submit" className="btn-dark btn-md w-full">
              <Plus className="h-4 w-4" strokeWidth={1.75} />
              <span>Save Customer Record</span>
            </button>
          </form>
        </section>
      </div>
    </div>
  );
}
