import React, { useState, useEffect, useMemo } from 'react';
import {
  collection,
  onSnapshot,
  addDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  doc,
  writeBatch,
  query,
  orderBy,
  serverTimestamp
} from 'firebase/firestore';
import { getToken } from 'firebase/messaging';
import { db, messaging } from './firebase';
import {
  Package,
  AlertTriangle,
  Plus,
  Minus,
  ShoppingCart,
  Printer,
  FileSpreadsheet,
  Search,
  CheckCircle2,
  Bell,
  Copy,
  Trash2,
  ArrowUpCircle,
  ClipboardList,
  Layers,
  X,
  Edit3,
  Loader2,
  CalendarClock,
  ArrowRight,
  Building2,
  Activity
} from 'lucide-react';

const BIDANG_LIST = [
  'Ortopedi',
  'Bedah Umum',
  'Mata (IOL)',
  'Urologi',
  'Bedah Saraf',
  'Obsgyn / THT',
  'Lainnya'
];

// Helper status Expired Date
const getEdStatus = (edDate) => {
  if (!edDate) return { status: 'none', label: 'Tanpa ED', days: null };
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const exp = new Date(edDate);
  const diffDays = Math.ceil((exp - today) / (1000 * 60 * 60 * 24));
  if (diffDays < 0) return { status: 'expired', label: 'Kedaluwarsa', days: diffDays };
  if (diffDays <= 90) return { status: 'near', label: `ED ${diffDays} hr lagi`, days: diffDays };
  return { status: 'safe', label: edDate, days: diffDays };
};

export default function App() {
  const [implants, setImplants] = useState([]);
  const [usages, setUsages] = useState([]);
  const [loading, setLoading] = useState(true);

  const [activeTab, setActiveTab] = useState('stok');
  const [reportSubTab, setReportSubTab] = useState('pemakaian');
  const [toast, setToast] = useState(null);

  // Filter Stok
  const [searchTerm, setSearchTerm] = useState('');
  const [quickFilter, setQuickFilter] = useState('Semua');
  const [filterBidang, setFilterBidang] = useState('Semua');

  // Keranjang Pemakaian (Cart)
  const [cart, setCart] = useState([]);
  const [cartSearch, setCartSearch] = useState('');
  const [showCartDropdown, setShowCartDropdown] = useState(false);

  // Form Pasien
  const [usageForm, setUsageForm] = useState(() => ({
    tanggal: new Date().toISOString().split('T')[0],
    namaPasien: '',
    noRM: '',
    bidang: 'Ortopedi',
    tindakan: '',
    operator: '',
    perawatOK: localStorage.getItem('sim_implan_last_nurse') || ''
  }));

  // Filter Laporan
  const [repStartDate, setRepStartDate] = useState(() => {
    const d = new Date();
    d.setDate(1);
    return d.toISOString().split('T')[0];
  });
  const [repEndDate, setRepEndDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [repBidang, setRepBidang] = useState('Semua');
  const [repKepemilikan, setRepKepemilikan] = useState('Semua');
  const [repVendor, setRepVendor] = useState('Semua');
  const [selectedPrintPatient, setSelectedPrintPatient] = useState(null);

  // Modal Tambah/Edit Implan & Restock
  const [showImplantModal, setShowImplantModal] = useState(false);
  const [editingImplant, setEditingImplant] = useState(null);
  const [implantForm, setImplantForm] = useState({
    nama: '',
    kode: '',
    bidang: 'Ortopedi',
    kategori: '',
    ukuran: '',
    kepemilikan: 'Stok RS',
    vendor: 'Logistik RS',
    stok: 0,
    minStok: 2,
    satuan: 'pcs',
    expiredDate: ''
  });

  const [restockModal, setRestockModal] = useState(null);
  const [restockQty, setRestockQty] = useState(1);
  const [restockLot, setRestockLot] = useState('');
  const [restockEd, setRestockEd] = useState('');
  const [restockNote, setRestockNote] = useState('');

  // Real-time Firestore Listeners
  useEffect(() => {
    const qImplants = query(collection(db, 'implants'), orderBy('nama', 'asc'));
    const unsubImplants = onSnapshot(
      qImplants,
      (snap) => {
        setImplants(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
        setLoading(false);
      },
      (err) => {
        console.error(err);
        setLoading(false);
      }
    );

    const qUsages = query(collection(db, 'usages'), orderBy('createdAt', 'desc'));
    const unsubUsages = onSnapshot(qUsages, (snap) => {
      setUsages(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
    });

    return () => {
      unsubImplants();
      unsubUsages();
    };
  }, []);

  const showToast = (message, type = 'success') => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 3800);
  };

  // Aktifkan Push Notification (FCM)
  const requestBrowserNotif = async () => {
    if (!('Notification' in window) || !('serviceWorker' in navigator)) {
      showToast('Browser ini belum mendukung push notification.', 'warning');
      return;
    }
    try {
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') {
        showToast('Izin notifikasi ditolak.', 'warning');
        return;
      }
      const reg = await navigator.serviceWorker.register('/sw.js');
      const token = await getToken(messaging, {
        vapidKey: 'BBdFj8B-bnsgOsXlCZyhT5AFarrTgyBGyHI2BEDbToQwU-Las039xtMRehOsqGb1zHeAzeshwBX6dP6xS1YuMmg',
        serviceWorkerRegistration: reg
      });
      if (token) {
        await setDoc(doc(db, 'fcm_tokens', token), {
          token,
          updatedAt: serverTimestamp()
        });
        showToast('Push notification aktif! HP ini akan menerima alert stok menipis.');
      }
    } catch (err) {
      console.error(err);
      showToast('Gagal mengaktifkan push notif: ' + err.message, 'warning');
    }
  };

  // Kirim Push Notification via Vercel API
  const triggerLowStockAlert = async (lowItems) => {
    if (lowItems.length === 0) return;
    const names = lowItems.map((i) => `${i.nama} (sisa ${i.stok})`).join(', ');
    try {
      await fetch('/api/send-push', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: '⚠️ Stok Implan Menipis!',
          body: `Segera restock: ${names}`
        })
      });
    } catch (err) {
      console.error('Gagal kirim push:', err);
    }
  };

  // Computed Stats
  const lowStockImplants = useMemo(
    () => implants.filter((item) => item.stok <= item.minStok),
    [implants]
  );

  const nearEdImplants = useMemo(
    () =>
      implants.filter((item) => {
        const ed = getEdStatus(item.expiredDate);
        return ed.status === 'expired' || ed.status === 'near';
      }),
    [implants]
  );

  const uniqueVendors = useMemo(() => {
    const set = new Set(implants.map((i) => i.vendor).filter(Boolean));
    return Array.from(set).sort();
  }, [implants]);

  const filteredImplants = useMemo(() => {
    return implants.filter((item) => {
      const q = searchTerm.toLowerCase();
      const matchSearch =
        (item.nama || '').toLowerCase().includes(q) ||
        (item.kode || '').toLowerCase().includes(q) ||
        (item.ukuran || '').toLowerCase().includes(q) ||
        (item.vendor || '').toLowerCase().includes(q);
      const matchBidang = filterBidang === 'Semua' || item.bidang === filterBidang;

      const ed = getEdStatus(item.expiredDate);
      const matchQuick =
        quickFilter === 'Semua' ||
        (quickFilter === 'Menipis' && item.stok > 0 && item.stok <= item.minStok) ||
        (quickFilter === 'Habis' && item.stok === 0) ||
        (quickFilter === 'ED' && (ed.status === 'expired' || ed.status === 'near')) ||
        (quickFilter === 'Stok RS' && item.kepemilikan === 'Stok RS') ||
        (quickFilter === 'Konsinyasi' && item.kepemilikan === 'Konsinyasi');

      return matchSearch && matchBidang && matchQuick;
    });
  }, [implants, searchTerm, filterBidang, quickFilter]);

  const cartAutocompleteOptions = useMemo(() => {
    const q = cartSearch.toLowerCase().trim();
    return implants
      .filter((imp) => imp.stok > 0)
      .filter(
        (imp) =>
          !q ||
          (imp.nama || '').toLowerCase().includes(q) ||
          (imp.ukuran || '').toLowerCase().includes(q) ||
          (imp.kode || '').toLowerCase().includes(q) ||
          (imp.bidang || '').toLowerCase().includes(q)
      )
      .slice(0, 8);
  }, [implants, cartSearch]);

  const filteredUsages = useMemo(() => {
    return usages
      .filter((u) => {
        const inDate = u.tanggal >= repStartDate && u.tanggal <= repEndDate;
        const matchBidang = repBidang === 'Semua' || u.bidang === repBidang;
        const hasMatchingItem = (u.items || []).some((it) => {
          const matchKep = repKepemilikan === 'Semua' || it.kepemilikan === repKepemilikan;
          const matchVen = repVendor === 'Semua' || it.vendor === repVendor;
          return matchKep && matchVen;
        });
        return inDate && matchBidang && hasMatchingItem;
      })
      .map((u) => ({
        ...u,
        items: (u.items || []).filter((it) => {
          const matchKep = repKepemilikan === 'Semua' || it.kepemilikan === repKepemilikan;
          const matchVen = repVendor === 'Semua' || it.vendor === repVendor;
          return matchKep && matchVen;
        })
      }));
  }, [usages, repStartDate, repEndDate, repBidang, repKepemilikan, repVendor]);

  const filteredStockReport = useMemo(() => {
    return implants.filter((item) => {
      const matchBidang = repBidang === 'Semua' || item.bidang === repBidang;
      const matchKep = repKepemilikan === 'Semua' || item.kepemilikan === repKepemilikan;
      const matchVen = repVendor === 'Semua' || item.vendor === repVendor;
      return matchBidang && matchKep && matchVen;
    });
  }, [implants, repBidang, repKepemilikan, repVendor]);

  // Cart Handlers
  const addToCart = (imp) => {
    if (imp.stok <= 0) {
      showToast(`Stok ${imp.nama} sedang habis.`, 'warning');
      return;
    }
    setCart((prev) => {
      const existing = prev.find((c) => c.implantId === imp.id);
      if (existing) {
        if (existing.qty >= imp.stok) {
          showToast(`Maksimal stok tersedia (${imp.stok} ${imp.satuan}).`, 'warning');
          return prev;
        }
        return prev.map((c) => (c.implantId === imp.id ? { ...c, qty: c.qty + 1 } : c));
      }
      return [...prev, { implantId: imp.id, qty: 1, noLot: '' }];
    });
    showToast(`${imp.nama} masuk ke keranjang pemakaian.`);
  };

  const updateCartQty = (implantId, delta) => {
    const imp = implants.find((i) => i.id === implantId);
    setCart((prev) =>
      prev
        .map((c) => {
          if (c.implantId !== implantId) return c;
          const nextQty = c.qty + delta;
          if (imp && nextQty > imp.stok) {
            showToast(`Stok tersisa hanya ${imp.stok} ${imp.satuan}.`, 'warning');
            return c;
          }
          return { ...c, qty: nextQty };
        })
        .filter((c) => c.qty > 0)
    );
  };

  const updateCartLot = (implantId, noLot) => {
    setCart((prev) => prev.map((c) => (c.implantId === implantId ? { ...c, noLot } : c)));
  };

  const removeFromCart = (implantId) => {
    setCart((prev) => prev.filter((c) => c.implantId !== implantId));
  };

  const totalCartQty = useMemo(() => cart.reduce((sum, c) => sum + c.qty, 0), [cart]);

  // Master Implan CRUD
  const openAddImplant = () => {
    setEditingImplant(null);
    setImplantForm({
      nama: '',
      kode: '',
      bidang: 'Ortopedi',
      kategori: '',
      ukuran: '',
      kepemilikan: 'Stok RS',
      vendor: 'Logistik RS',
      stok: 0,
      minStok: 2,
      satuan: 'pcs',
      expiredDate: ''
    });
    setShowImplantModal(true);
  };

  const openEditImplant = (item) => {
    setEditingImplant(item);
    setImplantForm({
      ...item,
      expiredDate: item.expiredDate || ''
    });
    setShowImplantModal(true);
  };

  const handleSaveImplant = async (e) => {
    e.preventDefault();
    if (!implantForm.nama.trim()) return;

    const cleanData = {
      nama: implantForm.nama.trim(),
      kode: (implantForm.kode || '').trim(),
      bidang: implantForm.bidang,
      kategori: (implantForm.kategori || '').trim(),
      ukuran: (implantForm.ukuran || '').trim(),
      kepemilikan: implantForm.kepemilikan,
      vendor:
        implantForm.kepemilikan === 'Stok RS' && !implantForm.vendor.trim()
          ? 'Logistik RS'
          : implantForm.vendor.trim(),
      stok: Number(implantForm.stok),
      minStok: Number(implantForm.minStok),
      satuan: (implantForm.satuan || 'pcs').trim(),
      expiredDate: implantForm.expiredDate || ''
    };

    try {
      if (editingImplant) {
        await updateDoc(doc(db, 'implants', editingImplant.id), cleanData);
        showToast('Data implan berhasil diperbarui.');
      } else {
        await addDoc(collection(db, 'implants'), {
          ...cleanData,
          createdAt: serverTimestamp()
        });
        showToast('Implan baru berhasil ditambahkan.');
      }
      setShowImplantModal(false);
    } catch (err) {
      showToast('Gagal menyimpan ke database: ' + err.message, 'warning');
    }
  };

  const handleDeleteImplant = async (id) => {
    if (window.confirm('Yakin ingin menghapus item implan ini dari daftar master?')) {
      try {
        await deleteDoc(doc(db, 'implants', id));
        showToast('Item implan dihapus.', 'warning');
      } catch (err) {
        showToast('Gagal menghapus: ' + err.message, 'warning');
      }
    }
  };

  // Restock Handler
  const handleRestockSubmit = async (e) => {
    e.preventDefault();
    if (!restockModal || Number(restockQty
