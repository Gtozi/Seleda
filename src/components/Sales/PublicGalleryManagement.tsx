import React, { useEffect, useMemo, useState } from 'react';
import { Image as ImageIcon, Plus, Trash2, Eye, EyeOff, ArrowUp, ArrowDown, Edit3, Check, X, ExternalLink, Building2, Loader2, Sparkles } from 'lucide-react';
import { normalizePublicImageUrl } from '../../utils/imageUrl';

interface GalleryItem {
  id: string;
  propertyId: string;
  propertyName: string;
  url: string;
  caption: string;
  category: string;
  displayOrder: number;
  isActive: boolean;
}

interface AutoImage {
  url: string;
  caption: string;
  category: string;
  source: string;
  propertyId: string | null;
  propertyName: string;
}

const CATEGORIES = ['Property', 'Rooms', 'Dining', 'Spa', 'Events', 'Amenities', 'Pool & Exterior'];

const asArray = (v: any): any[] => {
  if (Array.isArray(v)) return v;
  if (v && typeof v === 'object') {
    for (const k of ['data', 'items', 'records', 'rows', 'results']) {
      if (Array.isArray(v[k])) return v[k];
    }
  }
  return [];
};

const asObject = (v: any): Record<string, any> =>
  v && typeof v === 'object' && !Array.isArray(v) ? v : {};

const toText = (v: any): string => (v == null ? '' : typeof v === 'object' ? '' : String(v));

const num = (v: any): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

const normalizeGalleryItem = (it: any, index: number): GalleryItem => {
  const o = asObject(it);
  return {
    id: toText(o.id) || `gallery-${index}`,
    propertyId: toText(o.propertyId ?? o.property_id),
    propertyName: toText(o.propertyName ?? o.property_name),
    url: toText(o.url),
    caption: toText(o.caption),
    category: toText(o.category) || 'Property',
    displayOrder: num(o.displayOrder ?? o.display_order),
    isActive: o.isActive ?? o.is_active ? true : false,
  };
};

const normalizeAutoImage = (it: any, index: number): AutoImage => {
  const o = asObject(it);
  return {
    url: toText(o.url),
    caption: toText(o.caption),
    category: toText(o.category),
    source: toText(o.source),
    propertyId: o.propertyId == null && o.property_id == null ? null : toText(o.propertyId ?? o.property_id),
    propertyName: toText(o.propertyName ?? o.property_name),
  };
};

const normalizeProperty = (p: any, index: number): { id: string; name: string } => {
  const o = asObject(p);
  return { id: toText(o.id) || `prop-${index}`, name: toText(o.name ?? o.property_name) };
};

const PublicGalleryManagement: React.FC = () => {
  const [properties, setProperties] = useState<Array<{ id: string; name: string }>>([]);
  const [items, setItems] = useState<GalleryItem[]>([]);
  const [autoImages, setAutoImages] = useState<AutoImage[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [filterProp, setFilterProp] = useState('all');
  const [filterCat, setFilterCat] = useState('All');

  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [url, setUrl] = useState('');
  const [caption, setCaption] = useState('');
  const [category, setCategory] = useState('Property');
  const [propertyId, setPropertyId] = useState('');
  const [isActive, setIsActive] = useState(true);

  const loadGallery = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/sales/public-gallery', { credentials: 'include' });
      const data = asObject(await res.json().catch(() => ({})));
      if (!res.ok) throw new Error(toText(data.error) || 'Failed to load public gallery');
      const props = asArray(data.properties).filter((x) => x && typeof x === 'object').map(normalizeProperty);
      const galleryItems = asArray(data.items).filter((x) => x && typeof x === 'object').map(normalizeGalleryItem);
      const autoImgs = asArray(data.autoImages).filter((x) => x && typeof x === 'object').map(normalizeAutoImage);
      setProperties(props);
      setItems(galleryItems);
      setAutoImages(autoImgs);
      if (!propertyId && props.length) {
        setPropertyId(props[0].id);
      }
    } catch (e: any) {
      setError(e.message || 'Failed to load public gallery');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadGallery();
  }, []);

  const resetForm = () => {
    setEditingId(null);
    setUrl('');
    setCaption('');
    setCategory('Property');
    setIsActive(true);
    if (properties.length) setPropertyId(properties[0].id);
    setShowForm(false);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!url.trim()) return;
    setSaving(true);
    setError('');
    try {
      const endpoint = editingId ? `/api/sales/public-gallery/${editingId}` : '/api/sales/public-gallery';
      const method = editingId ? 'PATCH' : 'POST';
      const res = await fetch(endpoint, {
        method,
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          url: normalizePublicImageUrl(url),
          caption: caption.trim(),
          category,
          propertyId: propertyId || properties[0]?.id,
          isActive,
        }),
      });
      const data = asObject(await res.json().catch(() => ({})));
      if (!res.ok) throw new Error(toText(data.error) || 'Failed to save photo');
      await loadGallery();
      resetForm();
    } catch (e: any) {
      setError(e.message || 'Failed to save photo');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (item: GalleryItem) => {
    try {
      const res = await fetch(`/api/sales/public-gallery/${item.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ isActive: !item.isActive }),
      });
      if (!res.ok) throw new Error('Failed to update visibility');
      setItems(prev => prev.map(i => i.id === item.id ? { ...i, isActive: !i.isActive } : i));
    } catch (e: any) {
      setError(e.message);
    }
  };

  const handleMove = async (index: number, delta: -1 | 1) => {
    const targetIdx = index + delta;
    if (targetIdx < 0 || targetIdx >= filteredItems.length) return;
    const a = filteredItems[index];
    const b = filteredItems[targetIdx];
    try {
      await Promise.all([
        fetch(`/api/sales/public-gallery/${a.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ displayOrder: b.displayOrder }),
        }),
        fetch(`/api/sales/public-gallery/${b.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ displayOrder: a.displayOrder }),
        }),
      ]);
      await loadGallery();
    } catch (e: any) {
      setError(e.message || 'Failed to reorder');
    }
  };

  const handleDelete = async (id: string) => {
    try {
      const res = await fetch(`/api/sales/public-gallery/${id}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      if (!res.ok) throw new Error('Failed to delete photo');
      setItems(prev => prev.filter(i => i.id !== id));
    } catch (e: any) {
      setError(e.message);
    }
  };

  const filteredItems = useMemo(() => {
    return items.filter(i =>
      (filterProp === 'all' || i.propertyId === filterProp) &&
      (filterCat === 'All' || i.category === filterCat)
    );
  }, [items, filterProp, filterCat]);

  const filteredAuto = useMemo(() => {
    return autoImages.filter(i =>
      (filterProp === 'all' || !i.propertyId || i.propertyId === filterProp) &&
      (filterCat === 'All' || i.category === filterCat)
    );
  }, [autoImages, filterProp, filterCat]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white flex items-center gap-2.5">
            <ImageIcon className="text-amber-500" size={24} /> Public Gallery Management
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Curate photos displayed in the Public Portal Gallery tab alongside room &amp; property images.
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <a
            href="/public-portal?section=gallery"
            target="_blank"
            rel="noopener noreferrer"
            className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 flex items-center gap-1.5"
          >
            <ExternalLink size={14} /> Preview Public Gallery
          </a>
          <button
            type="button"
            onClick={() => { resetForm(); setShowForm(true); }}
            className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-stone-950 text-xs font-bold flex items-center gap-1.5 shadow-sm cursor-pointer"
          >
            <Plus size={15} /> Add Gallery Photo
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium">
          {error}
        </div>
      )}

      {/* Add / Edit Form */}
      {showForm && (
        <form onSubmit={handleSave} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              {editingId ? 'Edit Gallery Photo' : 'Add New Gallery Photo'}
            </h2>
            <button type="button" onClick={resetForm} className="text-slate-400 hover:text-slate-600">
              <X size={18} />
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Image URL</label>
              <input
                type="url"
                required
                value={url}
                onChange={e => setUrl(e.target.value)}
                placeholder="https://images.unsplash.com/..."
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Caption</label>
              <input
                type="text"
                value={caption}
                onChange={e => setCaption(e.target.value)}
                placeholder="e.g. Rooftop Infinity Pool at Sunset"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Category</label>
              <select
                value={category}
                onChange={e => setCategory(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"
              >
                {CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
            {properties.length > 0 && !editingId && (
              <div className="space-y-1.5">
                <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Property</label>
                <select
                  value={propertyId}
                  onChange={e => setPropertyId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"
                >
                  {properties.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </div>
            )}
          </div>
          {url.trim() && (
            <div className="flex items-center gap-3 pt-1">
              <img src={normalizePublicImageUrl(url)} alt="Preview" className="w-24 h-16 object-cover rounded-xl border border-slate-200" onError={e => { e.currentTarget.style.display = 'none'; }} />
              <label className="flex items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-300 cursor-pointer">
                <input type="checkbox" checked={isActive} onChange={e => setIsActive(e.target.checked)} className="accent-amber-500" />
                Visible on public website
              </label>
            </div>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={resetForm} className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600">
              Cancel
            </button>
            <button type="submit" disabled={saving} className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold flex items-center gap-1.5 disabled:opacity-50">
              {saving ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
              {editingId ? 'Save Changes' : 'Add Photo'}
            </button>
          </div>
        </form>
      )}

      {/* Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5">
        <div className="flex flex-wrap gap-1.5">
          {['All', ...CATEGORIES].map(c => (
            <button
              key={c}
              type="button"
              onClick={() => setFilterCat(c)}
              className={`px-3 py-1.5 rounded-full text-xs font-semibold transition cursor-pointer ${
                filterCat === c
                  ? 'bg-slate-900 text-white dark:bg-amber-500 dark:text-stone-950'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200'
              }`}
            >
              {c}
            </button>
          ))}
        </div>
        {properties.length > 1 && (
          <div className="flex items-center gap-2">
            <Building2 size={14} className="text-slate-400" />
            <select
              value={filterProp}
              onChange={e => setFilterProp(e.target.value)}
              className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-medium"
            >
              <option value="all">All Properties</option>
              {properties.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </div>
        )}
      </div>

      {/* Curated Gallery Grid */}
      <div className="space-y-3">
        <h2 className="text-sm font-bold uppercase tracking-wider text-slate-500">
          Curated Gallery Photos ({filteredItems.length})
        </h2>
        {loading ? (
          <div className="flex items-center justify-center py-12 text-slate-400 text-sm gap-2">
            <Loader2 size={16} className="animate-spin" /> Loading gallery...
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="bg-white dark:bg-slate-900 border border-dashed border-slate-300 dark:border-slate-700 rounded-2xl p-10 text-center space-y-2">
            <ImageIcon size={28} className="mx-auto text-slate-300" />
            <p className="text-sm font-semibold text-slate-600 dark:text-slate-300">No curated gallery photos yet</p>
            <p className="text-xs text-slate-400">Add custom photos above to highlight dining, spa, events, and amenities on the Public Gallery.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredItems.map((item, idx) => (
              <div
                key={item.id}
                className={`bg-white dark:bg-slate-900 border rounded-2xl overflow-hidden shadow-sm transition ${
                  item.isActive ? 'border-slate-200 dark:border-slate-800' : 'border-slate-200/60 opacity-60'
                }`}
              >
                <div className="relative h-44 bg-slate-100">
                  <img src={normalizePublicImageUrl(item.url)} alt={item.caption} className="w-full h-full object-cover" />
                  <span className="absolute top-2.5 left-2.5 px-2.5 py-0.5 rounded-full bg-black/70 text-white text-[10px] font-bold">
                    {item.category}
                  </span>
                  {!item.isActive && (
                    <span className="absolute top-2.5 right-2.5 px-2.5 py-0.5 rounded-full bg-amber-500 text-stone-950 text-[10px] font-bold">
                      Hidden
                    </span>
                  )}
                </div>
                <div className="p-4 space-y-3">
                  <div>
                    <p className="font-semibold text-sm text-slate-900 dark:text-white truncate">{item.caption || 'Untitled Photo'}</p>
                    {item.propertyName && <p className="text-[11px] text-slate-400 truncate">{item.propertyName}</p>}
                  </div>
                  <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800">
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => handleMove(idx, -1)}
                        disabled={idx === 0}
                        title="Move up"
                        className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 disabled:opacity-30"
                      >
                        <ArrowUp size={14} />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleMove(idx, 1)}
                        disabled={idx === filteredItems.length - 1}
                        title="Move down"
                        className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 disabled:opacity-30"
                      >
                        <ArrowDown size={14} />
                      </button>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => handleToggleActive(item)}
                        title={item.isActive ? 'Hide from website' : 'Show on website'}
                        className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500"
                      >
                        {item.isActive ? <Eye size={14} /> : <EyeOff size={14} />}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(item.id);
                          setUrl(item.url);
                          setCaption(item.caption);
                          setCategory(item.category);
                          setPropertyId(item.propertyId);
                          setIsActive(item.isActive);
                          setShowForm(true);
                        }}
                        title="Edit"
                        className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500"
                      >
                        <Edit3 size={14} />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(item.id)}
                        title="Delete"
                        className="p-1.5 rounded-lg hover:bg-rose-50 text-rose-500"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Auto-included room & property photos preview */}
      {filteredAuto.length > 0 && (
        <div className="space-y-3 pt-4 border-t border-slate-200 dark:border-slate-800">
          <h2 className="text-sm font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
            <Sparkles size={14} className="text-amber-500" /> Auto-Included from Rooms &amp; Property Setup ({filteredAuto.length})
          </h2>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            {filteredAuto.map((a, idx) => (
              <div key={`${a.url}-${idx}`} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                <img src={normalizePublicImageUrl(a.url)} alt={a.caption} className="w-full h-24 object-cover" />
                <div className="p-2">
                  <p className="text-xs font-semibold text-slate-800 dark:text-slate-200 truncate">{a.caption}</p>
                  <p className="text-[10px] text-slate-400 truncate">{a.source} · {a.category}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

export default PublicGalleryManagement;
