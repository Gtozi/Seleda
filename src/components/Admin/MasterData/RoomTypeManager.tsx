/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useRef } from 'react';
import { Plus, Search, Edit2, Trash2, DollarSign, Users, Maximize, X, Upload, Image as ImageIcon } from 'lucide-react';
import { ModalSystem } from '../../Shared/ModalSystem';
import { button } from '../../FrontOffice/brandTheme';
import { normalizePublicImageUrl } from '../../../utils/imageUrl';

export interface RoomTypeData {
  id: string;
  name: string;
  description: string;
  basePrice: number;
  maxOccupancy: number;
  bedConfiguration: string;
  roomSizeSqm: number;
  amenities: string[];
  imageUrl1: string;
  imageUrl2?: string;
  imageUrl3?: string;
  isActive: boolean;
  displayOrder: number;
  createdAt?: string;
  updatedAt?: string;
}

interface RoomTypeManagerProps {
  roomTypes: RoomTypeData[];
  onUpdate?: (roomTypes: RoomTypeData[]) => void;
  onAdd?: (roomType: Omit<RoomTypeData, 'id' | 'createdAt' | 'updatedAt'>) => Promise<void> | void;
  onEdit?: (id: string, updates: Partial<RoomTypeData>) => Promise<void> | void;
  onDelete?: (id: string) => Promise<void> | void;
}

// ── Data hardening helpers ──────────────────────────────────────
const asArray = (v: any): any[] => {
  if (Array.isArray(v)) return v;
  if (v && typeof v === 'object') {
    for (const k of ['data', 'items', 'records', 'rows', 'results', 'roomTypes', 'room_types', 'types']) {
      if (Array.isArray(v[k])) return v[k];
    }
  }
  return [];
};

const asObject = (v: any): Record<string, any> =>
  v && typeof v === 'object' && !Array.isArray(v) ? v : {};

const toText = (v: any): string => (v == null ? '' : typeof v === 'object' ? '' : String(v));

const num = (v: any, d = 0): number => {
  const n = typeof v === 'number' ? v : parseFloat(v);
  return Number.isFinite(n) ? n : d;
};

const toTextArray = (v: any): string[] =>
  asArray(v).map(toText).filter(s => s.length > 0);

const normalizeRoomType = (rt: any, i: number): RoomTypeData => {
  const o = asObject(rt);
  return {
    ...o,
    id: toText(o.id) || `rt-${i}`,
    name: toText(o.name ?? o.room_type_name ?? o.title),
    description: toText(o.description),
    basePrice: num(o.basePrice ?? o.base_price ?? o.price, 0),
    maxOccupancy: num(o.maxOccupancy ?? o.max_occupancy ?? o.occupancy, 0),
    bedConfiguration: toText(o.bedConfiguration ?? o.bed_configuration ?? o.bedType),
    roomSizeSqm: num(o.roomSizeSqm ?? o.room_size_sqm ?? o.size_sqm, 0),
    amenities: toTextArray(o.amenities),
    imageUrl1: toText(o.imageUrl1 ?? o.image_url_1 ?? o.image ?? o.imageUrl),
    imageUrl2: toText(o.imageUrl2 ?? o.image_url_2) || undefined,
    imageUrl3: toText(o.imageUrl3 ?? o.image_url_3) || undefined,
    isActive: o.isActive !== false && o.isActive !== 'false' && o.is_active !== false && o.is_active !== 'false',
    displayOrder: num(o.displayOrder ?? o.display_order, i),
    createdAt: toText(o.createdAt ?? o.created_at) || undefined,
    updatedAt: toText(o.updatedAt ?? o.updated_at) || undefined,
  } as RoomTypeData;
};

const normalizeForm = (rt: RoomTypeData | null): Partial<RoomTypeData> => ({
  name: toText(rt?.name),
  description: toText(rt?.description),
  basePrice: num(rt?.basePrice, 100) || 100,
  maxOccupancy: num(rt?.maxOccupancy, 2) || 2,
  bedConfiguration: toText(rt?.bedConfiguration) || '1 King Bed',
  roomSizeSqm: num(rt?.roomSizeSqm, 28) || 28,
  amenities: toTextArray(rt?.amenities),
  imageUrl1: toText(rt?.imageUrl1),
  imageUrl2: toText(rt?.imageUrl2) || '',
  imageUrl3: toText(rt?.imageUrl3) || '',
  isActive: rt?.isActive !== false,
  displayOrder: num(rt?.displayOrder, 0),
});

// Downscale photos before base64-encoding — keeps PATCH payloads small enough
// for proxy body limits and avoids storing multi-MB data URLs in the DB.
const MAX_IMAGE_DIMENSION = 1200;
const IMAGE_JPEG_QUALITY = 0.8;

const resizeImageToDataUrl = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, MAX_IMAGE_DIMENSION / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) return resolve(reader.result as string);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', IMAGE_JPEG_QUALITY));
      };
      img.onerror = () => reject(new Error('Could not read image'));
      img.src = reader.result as string;
    };
    reader.onerror = () => reject(new Error('Could not read file'));
    reader.readAsDataURL(file);
  });

// --------------- ROOM TYPE MODAL ---------------
interface RoomTypeModalProps {
  roomType: RoomTypeData | null;
  onSave: (data: Partial<RoomTypeData>) => Promise<void> | void;
  onClose: () => void;
}

function RoomTypeModal({ roomType, onSave, onClose }: RoomTypeModalProps) {
  const [form, setForm] = useState<Partial<RoomTypeData>>(() => normalizeForm(roomType));
  const [amenityInput, setAmenityInput] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRefs = [useRef<HTMLInputElement>(null), useRef<HTMLInputElement>(null), useRef<HTMLInputElement>(null)];

  const handleImageUpload = (index: number, file: File | null) => {
    if (!file) return;
    const keys = ['imageUrl1', 'imageUrl2', 'imageUrl3'] as const;
    resizeImageToDataUrl(file)
      .then(dataUrl => setForm(prev => ({ ...prev, [keys[index]]: dataUrl })))
      .catch(() => setError('Failed to process image.'));
  };

  const formAmenities = toTextArray(form.amenities);

  const handleAddAmenity = () => {
    if (amenityInput.trim() && !formAmenities.includes(amenityInput.trim())) {
      setForm({ ...form, amenities: [...formAmenities, amenityInput.trim()] });
      setAmenityInput('');
    }
  };

  const handleRemoveAmenity = (amenity: string) => {
    setForm({ ...form, amenities: formAmenities.filter(a => a !== amenity) });
  };

  const handleSubmit = async () => {
    const trimmedName = toText(form.name).trim();
    if (!trimmedName) {
      setError('Room type name is required.');
      return;
    }
    setError(null);
    setSaving(true);
    try {
      const keys = ['imageUrl1', 'imageUrl2', 'imageUrl3'] as const;
      const normalized: Partial<RoomTypeData> = { ...form, name: trimmedName };
      for (const k of keys) {
        const v = toText(normalized[k]);
        if (v) normalized[k] = normalizePublicImageUrl(v);
      }
      await onSave(normalized);
    } catch (err: any) {
      setError(err?.message || 'Failed to save room type.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalSystem
      isOpen={true}
      onClose={onClose}
      title={roomType ? 'Edit Room Type' : 'Add New Room Type'}
      variant="form"
      size="xl"
      showFooter={true}
      footer={
        <div className="flex gap-2 justify-end">
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="px-6 py-2.5 rounded-xl text-xs font-bold text-slate-500 border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 transition disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={handleSubmit}
            className="px-6 py-2.5 rounded-xl text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 transition shadow-lg shadow-indigo-500/20 disabled:opacity-50"
          >
            {saving ? 'Saving...' : roomType ? 'Save Changes' : 'Create Room Type'}
          </button>
        </div>
      }
    >
        <div className="space-y-4">
          {error && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-medium">
              {error}
            </div>
          )}
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="text-[10px] font-mono uppercase text-slate-400 font-bold">Room Type Name</label>
              <input 
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="w-full px-4 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-xs outline-none focus:ring-2 focus:ring-indigo-500/20"
                placeholder="e.g. Deluxe Suite"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-[10px] font-mono uppercase text-slate-400 font-bold">Base Price (per night)</label>
              <input 
                type="number"
                value={form.basePrice}
                onChange={(e) => setForm({ ...form, basePrice: Number(e.target.value) })}
                className="w-full px-4 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-xs outline-none focus:ring-2 focus:ring-indigo-500/20"
                placeholder="100"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-[10px] font-mono uppercase text-slate-400 font-bold">Description</label>
            <textarea 
              rows={3}
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              className="w-full px-4 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-xs outline-none focus:ring-2 focus:ring-indigo-500/20 resize-none"
              placeholder="Describe the room type features and amenities..."
            />
          </div>

          <div className="grid grid-cols-3 gap-4">
            <div className="space-y-1.5">
              <label className="text-[10px] font-mono uppercase text-slate-400 font-bold">Max Occupancy</label>
              <input 
                type="number"
                value={form.maxOccupancy}
                onChange={(e) => setForm({ ...form, maxOccupancy: Number(e.target.value) })}
                className="w-full px-4 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-xs outline-none focus:ring-2 focus:ring-indigo-500/20"
                placeholder="2"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-[10px] font-mono uppercase text-slate-400 font-bold">Room Size (sqm)</label>
              <input 
                type="number"
                value={form.roomSizeSqm}
                onChange={(e) => setForm({ ...form, roomSizeSqm: Number(e.target.value) })}
                className="w-full px-4 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-xs outline-none focus:ring-2 focus:ring-indigo-500/20"
                placeholder="28"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-[10px] font-mono uppercase text-slate-400 font-bold">Bed Configuration</label>
              <input 
                value={form.bedConfiguration}
                onChange={(e) => setForm({ ...form, bedConfiguration: e.target.value })}
                className="w-full px-4 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-xs outline-none focus:ring-2 focus:ring-indigo-500/20"
                placeholder="1 King Bed"
              />
            </div>
          </div>

          <div className="space-y-3">
            <label className="text-[10px] font-mono uppercase text-slate-400 font-bold">Amenities</label>
            <div className="flex gap-2">
              <input 
                value={amenityInput}
                onChange={(e) => setAmenityInput(e.target.value)}
                onKeyPress={(e) => e.key === 'Enter' && handleAddAmenity()}
                className="flex-1 px-4 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-xs outline-none focus:ring-2 focus:ring-indigo-500/20"
                placeholder="Add amenity (e.g. WiFi, TV, AC)"
              />
              <button 
                onClick={handleAddAmenity}
                className="px-4 py-2.5 bg-indigo-600 text-white rounded-xl text-xs font-bold hover:bg-indigo-700 transition"
              >
                Add
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              {formAmenities.map((amenity, idx) => (
                <div key={idx} className="px-3 py-1.5 bg-indigo-50 dark:bg-indigo-900/20 border border-indigo-100 dark:border-indigo-800 rounded-lg text-[10px] font-bold text-indigo-700 dark:text-indigo-300 flex items-center gap-2">
                  {amenity}
                  <button 
                    onClick={() => handleRemoveAmenity(amenity)}
                    className="hover:text-rose-500 transition-colors"
                  >
                    <X size={10} />
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-3">
            <label className="text-[10px] font-mono uppercase text-slate-400 font-bold">Images</label>
            <div className="grid grid-cols-3 gap-3">
              {[0, 1, 2].map((index) => {
                const keys = ['imageUrl1', 'imageUrl2', 'imageUrl3'] as const;
                const labels = ['Primary Image', 'Secondary Image', 'Tertiary Image'];
                const imageUrl = toText(form[keys[index]]);
                return (
                  <div key={index} className="space-y-1.5">
                    <label className="text-[8px] text-slate-400">{labels[index]}</label>
                    <div className="flex gap-1">
                      <input
                        ref={fileInputRefs[index]}
                        type="file"
                        accept="image/*"
                        onChange={(e) => handleImageUpload(index, e.target.files?.[0] || null)}
                        className="hidden"
                      />
                      <button
                        onClick={() => fileInputRefs[index].current?.click()}
                        className="px-2 py-1.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg text-[10px] font-bold text-slate-600 dark:text-slate-300 flex items-center gap-1 transition"
                      >
                        <Upload size={10} /> Upload
                      </button>
                    </div>
                    <input
                      value={imageUrl}
                      onChange={(e) => setForm({ ...form, [keys[index]]: e.target.value })}
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-[10px] outline-none focus:ring-2 focus:ring-indigo-500/20"
                      placeholder="Image URL or upload"
                    />
                    {imageUrl && (
                      <div className="w-full h-20 rounded-lg overflow-hidden bg-slate-100 relative">
                        <img
                          src={normalizePublicImageUrl(imageUrl)}
                          alt={`Preview ${index + 1}`}
                          className="w-full h-full object-cover"
                          onError={(e) => { e.currentTarget.style.display = 'none'; const p = e.currentTarget.parentElement?.querySelector('[data-img-error]') as HTMLElement | null; if (p) p.style.display = 'flex'; }}
                        />
                        <span data-img-error className="hidden absolute inset-0 items-center justify-center text-[9px] text-rose-500 font-semibold px-2 text-center">
                          Link not reachable — share file as "Anyone with the link"
                        </span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
    </ModalSystem>
  );
}

// --------------- ROOM TYPE MANAGER ---------------
export default function RoomTypeManager({ roomTypes, onUpdate, onAdd, onEdit, onDelete }: RoomTypeManagerProps) {
  const [showAddModal, setShowAddModal] = useState(false);
  const [editingRoomType, setEditingRoomType] = useState<RoomTypeData | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);

  const safeRoomTypes = asArray(roomTypes).map(normalizeRoomType);
  const q = searchQuery.toLowerCase();
  const filteredRoomTypes = safeRoomTypes.filter(rt =>
    toText(rt.name).toLowerCase().includes(q) ||
    toText(rt.description).toLowerCase().includes(q)
  );

  const handleSave = async (roomTypeData: Partial<RoomTypeData>) => {
    setActionError(null);
    if (editingRoomType) {
      const updates: Partial<RoomTypeData> = {
        ...roomTypeData,
        basePrice: num(roomTypeData.basePrice, editingRoomType.basePrice),
        maxOccupancy: Math.max(1, Math.round(num(roomTypeData.maxOccupancy, editingRoomType.maxOccupancy || 2))),
        roomSizeSqm: Math.max(0, Math.round(num(roomTypeData.roomSizeSqm, editingRoomType.roomSizeSqm || 0))),
        amenities: toTextArray(roomTypeData.amenities),
      };
      if (onEdit) {
        await onEdit(editingRoomType.id, updates);
      } else if (onUpdate) {
        const updated = safeRoomTypes.map(rt =>
          rt.id === editingRoomType.id
            ? { ...rt, ...updates, updatedAt: new Date().toISOString() }
            : rt
        );
        onUpdate(updated);
      }
      setEditingRoomType(null);
    } else {
      const payload: Omit<RoomTypeData, 'id' | 'createdAt' | 'updatedAt'> = {
        name: toText(roomTypeData.name).trim(),
        description: toText(roomTypeData.description),
        basePrice: Math.max(0, num(roomTypeData.basePrice, 100)),
        maxOccupancy: Math.max(1, Math.round(num(roomTypeData.maxOccupancy, 2) || 2)),
        bedConfiguration: toText(roomTypeData.bedConfiguration) || '1 King Bed',
        roomSizeSqm: Math.max(0, Math.round(num(roomTypeData.roomSizeSqm, 28) || 28)),
        amenities: toTextArray(roomTypeData.amenities),
        imageUrl1: toText(roomTypeData.imageUrl1),
        imageUrl2: toText(roomTypeData.imageUrl2) || undefined,
        imageUrl3: toText(roomTypeData.imageUrl3) || undefined,
        isActive: true,
        displayOrder: safeRoomTypes.length + 1,
      };
      if (onAdd) {
        await onAdd(payload);
      } else if (onUpdate) {
        const newRoomType: RoomTypeData = {
          ...payload,
          id: `rt_${Date.now()}`,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
        onUpdate([...safeRoomTypes, newRoomType]);
      }
    }
    setShowAddModal(false);
  };

  const handleDelete = async (id: string) => {
    setActionError(null);
    try {
      if (onDelete) {
        await onDelete(id);
      } else if (onUpdate) {
        const updated = safeRoomTypes.filter(rt => rt.id !== id);
        onUpdate(updated);
      }
    } catch (err: any) {
      setActionError(err?.message || 'Failed to delete room type.');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h4 className="text-[10px] font-mono font-bold uppercase text-slate-700 dark:text-slate-300 tracking-widest">Room Types</h4>
        <div className="flex items-center gap-2">
          <span className="text-[9px] font-bold text-slate-400 bg-slate-200 dark:bg-slate-800 px-2 py-0.5 rounded-full">{safeRoomTypes.length}</span>
          <button 
            onClick={() => setShowAddModal(true)}
            className="w-8 h-8 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg flex items-center justify-center transition-colors"
          >
            <Plus size={14} />
          </button>
        </div>
      </div>

      <div className="relative">
        <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
        <input 
          type="text" 
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Search room types..."
          className="w-full pl-9 pr-4 py-2 bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-xs outline-none focus:ring-2 focus:ring-indigo-500/20"
        />
      </div>

      {actionError && (
        <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-medium">
          {actionError}
        </div>
      )}

      <div className="space-y-3 max-h-[400px] overflow-y-auto">
        {filteredRoomTypes.length === 0 ? (
          <div className="text-center py-8 text-slate-400 text-xs italic">
            No room types found
          </div>
        ) : (
          filteredRoomTypes.map((rt) => (
            <div key={rt.id} className="bg-white dark:bg-slate-950 rounded-xl border border-slate-200 dark:border-slate-800 p-4 hover:border-indigo-300 transition-colors">
              <div className="flex gap-4">
                {rt.imageUrl1 && (
                  <div className="w-20 h-20 rounded-lg overflow-hidden flex-shrink-0 bg-slate-100">
                    <img src={rt.imageUrl1} alt={rt.name} className="w-full h-full object-cover" />
                  </div>
                )}
                <div className="flex-1 min-w-0">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h5 className="text-xs font-bold text-slate-900 dark:text-white uppercase">{rt.name}</h5>
                      <p className="text-[10px] text-slate-500 line-clamp-2 mt-1">{rt.description}</p>
                    </div>
                    <div className="flex gap-1">
                      <button 
                        onClick={() => { setEditingRoomType(rt); setShowAddModal(true); }}
                        className="p-1.5 hover:bg-indigo-50 text-slate-400 hover:text-indigo-600 rounded-lg transition"
                      >
                        <Edit2 size={12} />
                      </button>
                      <button 
                        onClick={() => handleDelete(rt.id)}
                        className="p-1.5 hover:bg-rose-50 text-slate-400 hover:text-rose-600 rounded-lg transition"
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  </div>
                  <div className="flex items-center gap-4 mt-3">
                    <div className="flex items-center gap-1 text-[10px] text-slate-600">
                      <DollarSign size={10} className="text-emerald-500" />
                      <span className="font-bold">{rt.basePrice}/night</span>
                    </div>
                    <div className="flex items-center gap-1 text-[10px] text-slate-600">
                      <Users size={10} className="text-indigo-500" />
                      <span className="font-bold">{rt.maxOccupancy} guests</span>
                    </div>
                    <div className="flex items-center gap-1 text-[10px] text-slate-600">
                      <Maximize size={10} className="text-amber-500" />
                      <span className="font-bold">{rt.roomSizeSqm}sqm</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          ))
        )}
      </div>

      {showAddModal && (
        <RoomTypeModal
          roomType={editingRoomType}
          onSave={handleSave}
          onClose={() => { setShowAddModal(false); setEditingRoomType(null); }}
        />
      )}
    </div>
  );
}
