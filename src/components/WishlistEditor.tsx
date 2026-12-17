'use client';

import { useEffect, useState } from 'react';
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import type { CurrencyCode, ParticipantProfile, WishlistItem } from '@shared/types';
import {
  ArrowDown,
  ArrowUp,
  BellOff,
  GripVertical,
  Plus,
  Save,
  Star,
  Trash2,
} from 'lucide-react';

function SortableWishlistRow({
  item,
  index,
  total,
  currency,
  onToggleTopWish,
  onMove,
  onRemove,
}: {
  item: WishlistItem;
  index: number;
  total: number;
  currency: CurrencyCode;
  onToggleTopWish: (id: string) => void;
  onMove: (index: number, delta: -1 | 1) => void;
  onRemove: (id: string) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } =
    useSortable({ id: item.id });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.6 : 1,
  };

  return (
    <li
      ref={setNodeRef}
      style={style}
      className={`flex items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-sm sss-subtle ${
        item.isTopWish ? 'ring-1 ring-[#F5C451]' : ''
      }`}
    >
      <div className="flex items-center gap-2 min-w-0">
        <button
          type="button"
          {...attributes}
          {...listeners}
          aria-label={`Drag to reorder ${item.title}`}
          className="p-1 sss-muted hover:opacity-100 cursor-grab active:cursor-grabbing"
        >
          <GripVertical className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={() => onToggleTopWish(item.id)}
          aria-label={item.isTopWish ? `Remove Top Wish star from ${item.title}` : `Star ${item.title} as Top Wish`}
          aria-pressed={Boolean(item.isTopWish)}
          className="p-1 rounded-lg hover:bg-white/10 transition"
          title="Mark as Top Wish"
        >
          <Star
            className={`w-4 h-4 ${
              item.isTopWish ? 'text-[#F5C451] fill-[#F5C451]' : 'sss-muted'
            }`}
          />
        </button>

        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <p className="font-semibold truncate">{item.title}</p>
            {item.isTopWish && (
              <span className="shrink-0 rounded-full sss-btn-primary px-2 py-0.5 text-[10px]">
                Top Wish
              </span>
            )}
          </div>
          <p className="text-xs sss-muted truncate">
            {item.estimatedPrice !== undefined
              ? `${item.estimatedPrice} ${currency}`
              : 'No price'}
            {item.notes ? ` · ${item.notes}` : ''}
          </p>
        </div>
      </div>

      <div className="flex items-center gap-1 shrink-0">
        <button
          type="button"
          disabled={index === 0}
          onClick={() => onMove(index, -1)}
          aria-label={`Move ${item.title} up`}
          className="p-1 rounded sss-muted hover:opacity-100 disabled:opacity-30"
        >
          <ArrowUp className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          disabled={index === total - 1}
          onClick={() => onMove(index, 1)}
          aria-label={`Move ${item.title} down`}
          className="p-1 rounded sss-muted hover:opacity-100 disabled:opacity-30"
        >
          <ArrowDown className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => onRemove(item.id)}
          className="p-1 rounded sss-muted hover:text-rose-400"
          aria-label={`Remove ${item.title}`}
        >
          <Trash2 className="w-4 h-4" />
        </button>
      </div>
    </li>
  );
}

export function WishlistEditor({
  me,
  budgetAmount,
  currency,
  onSave,
}: {
  me: ParticipantProfile;
  budgetAmount: number;
  currency: CurrencyCode;
  onSave: (payload: {
    displayName: string;
    city: string;
    shippingAddress: string;
    allergiesNotes: string;
    wishlist: WishlistItem[];
    emailOptOut: boolean;
  }) => Promise<void>;
}) {
  const [displayName, setDisplayName] = useState(me.displayName);
  const [city, setCity] = useState(me.city ?? '');
  const [shippingAddress, setShippingAddress] = useState(me.shippingAddress ?? '');
  const [allergiesNotes, setAllergiesNotes] = useState(me.allergiesNotes ?? '');
  const [wishlist, setWishlist] = useState<WishlistItem[]>(me.wishlist ?? []);
  const [emailOptOut, setEmailOptOut] = useState(Boolean(me.emailOptOut));

  const [newTitle, setNewTitle] = useState('');
  const [newUrl, setNewUrl] = useState('');
  const [newPrice, setNewPrice] = useState('');
  const [newNotes, setNewNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  const sensors = useSensors(
    useSensor(PointerSensor),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  useEffect(() => {
    setDisplayName(me.displayName);
    setCity(me.city ?? '');
    setShippingAddress(me.shippingAddress ?? '');
    setAllergiesNotes(me.allergiesNotes ?? '');
    setWishlist(me.wishlist ?? []);
    setEmailOptOut(Boolean(me.emailOptOut));
  }, [me]);

  function addItem() {
    setError(null);
    const title = newTitle.trim();
    if (!title) return;
    const price = newPrice ? Number(newPrice) : undefined;
    if (price !== undefined && (Number.isNaN(price) || price > budgetAmount || price < 0)) {
      setError(`Estimated price must be between 0 and ${budgetAmount} ${currency}.`);
      return;
    }

    const item: WishlistItem = {
      id:
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID()
          : `${Date.now()}`,
      title,
      url: newUrl.trim() || undefined,
      estimatedPrice: price,
      notes: newNotes.trim() || undefined,
      isTopWish: false,
    };
    setWishlist((prev) => [...prev, item]);
    setNewTitle('');
    setNewUrl('');
    setNewPrice('');
    setNewNotes('');
  }

  function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (over && active.id !== over.id) {
      setWishlist((items) => {
        const oldIdx = items.findIndex((i) => i.id === active.id);
        const newIdx = items.findIndex((i) => i.id === over.id);
        return arrayMove(items, oldIdx, newIdx);
      });
    }
  }

  function moveItem(index: number, delta: -1 | 1) {
    const target = index + delta;
    if (target < 0 || target >= wishlist.length) return;
    setWishlist((items) => arrayMove(items, index, target));
  }

  function toggleTopWish(id: string) {
    setWishlist((items) =>
      items.map((item) =>
        item.id === id ? { ...item, isTopWish: !item.isTopWish } : item
      )
    );
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setSavedMsg(null);
    try {
      await onSave({
        displayName,
        city,
        shippingAddress,
        allergiesNotes,
        wishlist,
        emailOptOut,
      });
      setSavedMsg('Shipping address, wishlist order & reminder preferences saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save profile.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="sss-card rounded-2xl p-6 shadow-lg space-y-5">
      <div>
        <h2 className="font-display text-lg font-bold">
          Your Shipping & Interactive Wishlist
        </h2>
        <p className="text-xs sss-muted mt-0.5">
          Drag or use the arrows to prioritize items, star your Top Wish, and keep your
          shipping address private to your Secret Santa.
        </p>
      </div>

      <div className="grid sm:grid-cols-2 gap-3">
        <div>
          <label className="block text-xs font-semibold mb-1">Display Name</label>
          <input
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            required
            className="w-full rounded-xl sss-input px-3 py-2 text-sm"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold mb-1">
            City (Shown on World Map)
          </label>
          <input
            value={city}
            onChange={(e) => setCity(e.target.value)}
            placeholder="e.g. Seattle, WA"
            className="w-full rounded-xl sss-input px-3 py-2 text-sm"
          />
        </div>
      </div>

      <div>
        <label className="block text-xs font-semibold mb-1">
          Private Shipping Address (Only your Santa sees this)
        </label>
        <textarea
          value={shippingAddress}
          onChange={(e) => setShippingAddress(e.target.value)}
          rows={2}
          placeholder="Street, Apt/Suite, City, State/Postal Code, Country"
          className="w-full rounded-xl sss-input px-3 py-2 text-sm"
        />
      </div>

      <div>
        <label className="block text-xs font-semibold mb-1">
          Allergies, Sizes & Preferences
        </label>
        <input
          value={allergiesNotes}
          onChange={(e) => setAllergiesNotes(e.target.value)}
          placeholder="e.g. Nut allergy, loves pour-over coffee, shirt size M"
          className="w-full rounded-xl sss-input px-3 py-2 text-sm"
        />
      </div>

      <div className="border-t border-white/15 pt-4">
        <h3 className="text-sm font-bold mb-2">
          Wishlist Items (Max {budgetAmount} {currency})
        </h3>

        {wishlist.length > 0 && (
          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            onDragEnd={handleDragEnd}
          >
            <SortableContext
              items={wishlist.map((w) => w.id)}
              strategy={verticalListSortingStrategy}
            >
              <ul className="space-y-2 mb-3">
                {wishlist.map((item, idx) => (
                  <SortableWishlistRow
                    key={item.id}
                    item={item}
                    index={idx}
                    total={wishlist.length}
                    currency={currency}
                    onToggleTopWish={toggleTopWish}
                    onMove={moveItem}
                    onRemove={(id) =>
                      setWishlist((prev) => prev.filter((x) => x.id !== id))
                    }
                  />
                ))}
              </ul>
            </SortableContext>
          </DndContext>
        )}

        <div className="grid sm:grid-cols-12 gap-2">
          <input
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            placeholder="Gift title"
            className="sm:col-span-5 rounded-xl sss-input px-3 py-2 text-sm"
          />
          <input
            value={newPrice}
            onChange={(e) => setNewPrice(e.target.value)}
            type="number"
            min="0"
            max={budgetAmount}
            step="0.01"
            placeholder={`Price (≤${budgetAmount})`}
            className="sm:col-span-3 rounded-xl sss-input px-3 py-2 text-sm"
          />
          <input
            value={newUrl}
            onChange={(e) => setNewUrl(e.target.value)}
            placeholder="https://... (optional)"
            className="sm:col-span-4 rounded-xl sss-input px-3 py-2 text-sm"
          />
          <input
            value={newNotes}
            onChange={(e) => setNewNotes(e.target.value)}
            placeholder="Color, size, or notes (optional)"
            className="sm:col-span-9 rounded-xl sss-input px-3 py-2 text-sm"
          />
          <button
            type="button"
            onClick={addItem}
            className="sm:col-span-3 inline-flex items-center justify-center gap-1 rounded-xl sss-subtle text-xs font-bold px-3 py-2 hover:opacity-90"
          >
            <Plus className="w-4 h-4" /> Add Item
          </button>
        </div>
      </div>

      <label className="flex items-center gap-2.5 text-xs sss-subtle rounded-xl px-3.5 py-2.5 cursor-pointer">
        <input
          type="checkbox"
          checked={emailOptOut}
          onChange={(e) => setEmailOptOut(e.target.checked)}
          className="rounded"
        />
        <BellOff className="w-4 h-4 sss-muted shrink-0" />
        <span>
          Opt out of scheduled reminder emails for this exchange (SES reminders)
        </span>
      </label>

      {error && (
        <p className="text-xs rounded-xl bg-rose-500/15 border border-rose-400/35 px-3 py-2">
          {error}
        </p>
      )}
      {savedMsg && (
        <p className="text-xs rounded-xl bg-emerald-500/15 border border-emerald-400/35 px-3 py-2">
          {savedMsg}
        </p>
      )}

      <button
        type="submit"
        disabled={saving}
        className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl sss-btn-secondary text-sm px-5 py-2.5 transition hover:opacity-90 disabled:opacity-50"
      >
        <Save className="w-4 h-4" />
        {saving ? 'Saving...' : 'Save Shipping & Wishlist'}
      </button>
    </form>
  );
}
