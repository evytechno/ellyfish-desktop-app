<script>
  import PiItemCategorySelect from "$lib/components/PiItemCategorySelect.svelte";
  import { sortBankAccounts } from "$lib/utils/bankAccounts";
  const defaultCategory = { categoryId: null, categoryName: null };
  import { createEventDispatcher } from "svelte";
  import { authApiFetch } from "$lib/api/client";
  import { API_ROUTES } from "$lib/constants/apiRoutes";
  import { companiesAllStore } from "$lib/stores/dataStores";
  import { get } from "svelte/store";
  import { checkAuth } from "$lib/utils/auth";
  import Swal from "sweetalert2";
  import QuillEditor from "$lib/components/QuillEditor.svelte";
  import WoSiteLocation from "$lib/components/WoSiteLocation.svelte";

  // ── Props ─────────────────────────────────────────────────────────────────
  export let open = false;
  export let type = "PI";   // "PI" | "WO" | "TI"
  export let order = null;
  export let preferredCompanyId = null;

  const dispatch = createEventDispatcher();

  // ── Derived ───────────────────────────────────────────────────────────────
  $: pi  = order?.orderPayments?.[0] ?? null;
  $: wo  = order?.workOrders?.[0]   ?? null;
  $: ti  = order?.invoices?.[0]     ?? null;
  $: doc = type === "PI" ? pi : type === "WO" ? wo : ti;
  $: isView   = !!doc;
  $: isCreate = !doc;
  $: modalTitle = type === "PI" ? "Proforma Invoice" : type === "WO" ? "Work Order" : "Tax Invoice";
  $: detailUrl  = type === "PI"
    ? `/admin/invoice/${pi?.id}`
    : type === "WO"
    ? `/admin/workorder/${wo?.id}`
    : `/admin/invoice/tax/${ti?.id}`;

  // ── Shared ────────────────────────────────────────────────────────────────
  let step      = 1;
  let loading   = false;
  let formErrors = {};
  let companies  = [];
  let companyId  = null;
  let bankAccounts       = [];
  let selectedBankAccount = null;

  const unitOptions = ["Pcs", "Kg", "g", "L", "mL", "m", "cm", "Set", "Box", "Nos", "Ton"];

  // ── PI / TI fields ────────────────────────────────────────────────────────
  let invoiceDate      = today();
  let piTitle          = "";
  let docOrderType     = "";
  let poNumber         = "";
  let poDate           = null;
  let currency         = "INR";
  let paymentMethod    = "Other";
  let piStatus         = "To Pay";
  let priceTerms       = "";
  let swiftCode        = "";
  let termsConditions  = "";
  let remarks          = "";
  let discount         = 0;
  let totalAmountTitle = "Total Amount";
  /** Manual override only. 0 / empty = use calculated total. */
  let totalAmountValue = 0;

  // Bill To
  let billToName       = "";
  let billToAddress    = "";
  let billToGSTNumber  = "";
  let billToMobile     = "";
  let billToEmail      = "";
  // Ship To
  let shipToName       = "";
  let shipToAddress    = "";
  let shipToGSTNumber  = "";
  let shipToMobile     = "";
  let shipToEmail      = "";
  let shipToSameAsBillTo = false;

  let items      = [];
  let extraItems = [];
  let taxItems   = [];
  let isOutOfIndia = false;

  // Tax slab selector
  let taxCountry    = "India";
  let taxState      = "Rajasthan";
  let taxSlab       = null;

  const indianStates = [
    "Andhra Pradesh","Arunachal Pradesh","Assam","Bihar","Chhattisgarh","Goa","Gujarat",
    "Haryana","Himachal Pradesh","Jharkhand","Karnataka","Kerala","Madhya Pradesh",
    "Maharashtra","Manipur","Meghalaya","Mizoram","Nagaland","Odisha","Punjab","Rajasthan",
    "Sikkim","Tamil Nadu","Telangana","Tripura","Uttar Pradesh","Uttarakhand","West Bengal",
    "Andaman and Nicobar Islands","Chandigarh","Dadra and Nagar Haveli and Daman and Diu",
    "Delhi","Jammu and Kashmir","Ladakh","Lakshadweep","Puducherry"
  ];

  // ── WO fields ─────────────────────────────────────────────────────────────
  const _year2 = String(new Date().getFullYear()).slice(-2);
  $: woNoPreview = (() => {
    if (!companyId) return "";
    const c = companies.find(c => c.id === companyId);
    if (!c) return "";
    const prefix = c.name.trim().split(/\s+/)[0].toUpperCase().slice(0, 4);
    return `${prefix}${_year2}-**`;
  })();

  let workOrderDate        = today();
  let woOrderType          = "";
  let woPoNumber           = "";
  let dispatchAddress      = "";
  let dispatchPincode      = "";
  let siteLatitude = "";
  let siteLongitude = "";
  let siteCity = "";
  let siteState = "";
  let transporterName      = "";
  let packingType          = null;
  let packingCharges       = null;
  let inCoterms            = null;
  let inCotermsBy          = null;
  let woPaymentMethod      = null;
  let installationEngineer = "";
  let installationDate     = null;
  let woItems              = [];
  let woRemarks            = "";

  const inCotermsArray        = ["In India", "Outside India"];
  const inCotermsInArray      = ["Ex", "Door Delivery", "Godown"];
  /** Paid → Ex, Godown, Door Delivery; To Pay / COD (and other non-Paid) → Ex, Godown only */
  const inCotermsByPaid       = ["Ex", "Godown", "Door Delivery"];
  const inCotermsByToPay      = ["Ex", "Godown"];

  function inferDocOrderType(...texts) {
    for (const raw of texts) {
      const s = String(raw || "").trim().toLowerCase().replace(/[\s_-]+/g, "");
      if (!s) continue;
      if (s === "machine") return "Machine";
      if (s === "abrasive") return "Abrasive";
      if (s === "spareparts" || s === "sparepart") return "SpareParts";
      const c = String(raw || "").toLowerCase();
      if (c.includes("machine")) return "Machine";
      if (c.includes("abrasive") || c.includes("abresive")) return "Abrasive";
      if (c.includes("spare")) return "SpareParts";
    }
    return "";
  }
  const inCotermsOutsideArray = ["Ex", "FOB", "CIF"];
  const paymentMethodArray    = ["To Pay", "Paid"];

  /** India Incoterms By options for PI, driven by Status. */
  function piInCotermsByOptions(status) {
    const s = String(status || "").trim().toLowerCase();
    if (s === "paid") return inCotermsByPaid;
    return inCotermsByToPay; // To Pay, COD, Partially Paid
  }

  $: piAllowedInCotermsBy =
    inCoterms === "Outside India"
      ? inCotermsOutsideArray
      : piInCotermsByOptions(piStatus);

  $: if (
    type === "PI" &&
    inCoterms !== "Outside India" &&
    inCotermsBy &&
    !piAllowedInCotermsBy.includes(inCotermsBy)
  ) {
    inCotermsBy = null;
  }

  // ── Steps config ──────────────────────────────────────────────────────────
  $: steps = type === "PI"
    ? ["Basic Info & Bill/Ship To", "Line Items", "Charges, Tax & Notes"]
    : type === "WO"
    ? ["Basic Info & Logistics", "Items & Remarks"]
    : ["Invoice Info & Bill/Ship To", "Items, Charges & Tax"];

  // ── Totals (plain let — updated explicitly via recompute()) ──────────────
  let itemsSubtotal = 0;
  let extraSubtotal = 0;
  let baseAmount    = 0;
  let taxTotal      = 0;
  let calculatedTotal = 0;

  $: currencySymbol = currency === "USD" ? "$" : "₹";
  /** Display / submit total: override when > 0, else calculated. */
  $: effectiveTotal =
    (parseFloat(totalAmountValue) || 0) > 0
      ? Math.round(parseFloat(totalAmountValue))
      : calculatedTotal;

  /**
   * Explicit recompute — called after any change that affects totals.
   * Avoids Svelte reactive-ordering issues entirely.
   * Does NOT overwrite totalAmountValue (manual override).
   */
  function recompute() {
    itemsSubtotal    = items.reduce((s, i) => s + (parseFloat(i.total) || 0), 0);
    extraSubtotal    = extraItems.reduce((s, i) => s + (parseFloat(i.total) || 0), 0);
    const taxableExtraSubtotal = extraItems.reduce(
      (s, i) => s + (i.taxable !== false ? (parseFloat(i.total) || 0) : 0), 0);
    baseAmount       = itemsSubtotal + taxableExtraSubtotal - (parseFloat(discount) || 0);
    taxTotal         = taxItems.reduce((s, t) =>
      s + parseFloat(((baseAmount * (parseFloat(t.percentage) || 0)) / 100).toFixed(2)), 0);
    calculatedTotal  = Math.round(itemsSubtotal + extraSubtotal - (parseFloat(discount) || 0) + taxTotal);
  }

  // Helper: single tax item amount for template display
  function taxItemTotal(t) {
    return parseFloat(((baseAmount * (parseFloat(t.percentage) || 0)) / 100).toFixed(2));
  }

  // ── Init on open ──────────────────────────────────────────────────────────
  let initSeq = 0;
  $: if (open && order) {
    const seq = ++initSeq;
    init(seq);
  }

  function today() { return new Date(Date.now() + 5.5 * 60 * 60 * 1000).toISOString().split("T")[0]; }

  function companyChange(id) {
    const c = companies.find(c => c.id == id);
    bankAccounts        = sortBankAccounts(c?.bankAccounts || []);
    selectedBankAccount = bankAccounts[0] || null;
    if (selectedBankAccount?.swiftCode) swiftCode = selectedBankAccount.swiftCode;
  }

  function bankAccountChange(account) {
    selectedBankAccount = account;
    if (account?.swiftCode) swiftCode = account.swiftCode;
  }

  function bankLabel(b) {
    const parts = [];
    if (b.label)         parts.push(b.label);
    if (b.bankName)      parts.push(b.bankName);
    if (b.accountNumber) parts.push(`(••••${String(b.accountNumber).slice(-4)})`);
    return parts.join(" — ");
  }

  /** Order detail often has empty companies cache — load if needed. */
  async function ensureCompanies() {
    let list = get(companiesAllStore) || [];
    if (!Array.isArray(list) || list.length === 0) {
      try {
        list = await authApiFetch(`${API_ROUTES.COMPANY}/all`);
        if (Array.isArray(list)) companiesAllStore.set(list);
      } catch {
        list = [];
      }
    }
    companies = Array.isArray(list) ? list : [];
    return companies;
  }

  /** Basic order payload may omit PI.company — fetch PI if needed. */
  async function resolvePiCompanyId() {
    let id = Number(pi?.company?.id ?? pi?.companyId ?? 0) || null;
    if (id || !pi?.id) return id;
    try {
      const fullPi = await authApiFetch(`${API_ROUTES.ORDER_PAYMENT}/${pi.id}`);
      return Number(fullPi?.company?.id ?? fullPi?.companyId ?? 0) || null;
    } catch {
      return null;
    }
  }

  function applyCompanyId(id) {
    const m = companies.find((c) => c.id === Number(id));
    if (!m) return false;
    companyId = m.id;
    companyChange(m.id);
    return true;
  }

  async function init(seq = initSeq) {
    step       = 1;
    formErrors = {};
    loading    = false;
    shipToSameAsBillTo = false;

    const currentUser = checkAuth();
    await ensureCompanies();
    if (seq !== initSeq) return;

    const piCompanyId =
      type === "WO" ? await resolvePiCompanyId() : Number(pi?.company?.id ?? pi?.companyId ?? 0) || null;
    if (seq !== initSeq) return;

    // WO create: prefer company already set on the linked PI
    const targetCompanyId =
      (type === "WO" && piCompanyId) ||
      preferredCompanyId ||
      currentUser?.companyId;

    if (type === "WO" && piCompanyId) {
      applyCompanyId(piCompanyId);
    } else if (!companyId && targetCompanyId) {
      applyCompanyId(targetCompanyId);
    }


    if (type === "PI") {
      invoiceDate      = today();
      piTitle          = order?.title || "";
      docOrderType     = inferDocOrderType(order?.category, order?.title);
      poNumber         = ""; poDate = null;
      currency         = order?.currency || "INR";
      paymentMethod    = "Other";
      piStatus         = "To Pay";
      priceTerms       = order?.priceTerms || "";
      swiftCode        = "";
      termsConditions  = "";
      remarks          = "";
      discount         = 0;
      totalAmountTitle = "Total Amount";
      totalAmountValue = 0;

      const client = order?.orderContacts?.[0]?.clientContact || order?.orderClients?.[0];
      billToName      = client?.name    || order?.company || "";
      billToAddress   = client?.address || "";
      billToGSTNumber = order?.gstNumber || "";
      billToMobile    = client?.mobile  || "";
      billToEmail     = client?.email   || "";
      shipToName      = billToName;
      shipToAddress   = billToAddress;
      shipToGSTNumber = billToGSTNumber;
      shipToMobile    = billToMobile;
      shipToEmail     = billToEmail;

      items = order?.price
        ? [{ item: order.title || "Supply of Goods", quantity: 1, unit: "Pcs", unitPrice: parseFloat(order.price), hsCode: "", total: parseFloat(order.price), ...defaultCategory }]
        : [{ item: "", quantity: 1, unit: "Pcs", unitPrice: 0, hsCode: "", total: 0, ...defaultCategory }];
      extraItems   = [];
      isOutOfIndia = false;
      taxCountry   = "India";
      taxState     = "Rajasthan";
      taxSlab      = 18;
      taxItems     = [];
      applyTaxSlab();

    } else if (type === "WO") {
      workOrderDate        = today();
      // Prefer PI orderType when creating WO from an order that already has a PI
      woOrderType          = inferDocOrderType(
        pi?.orderType, order?.category, order?.title, pi?.title,
      );
      woPoNumber           = "";
      dispatchAddress      = ""; dispatchPincode = "";
      siteLatitude = ""; siteLongitude = ""; siteCity = ""; siteState = "";
      transporterName      = "";
      packingType          = null; packingCharges = null;
      inCoterms            = null; inCotermsBy = null;
      woPaymentMethod      = null;
      installationEngineer = ""; installationDate = null;
      woRemarks            = "";
      woItems = pi?.items?.length
        ? pi.items.map(i => ({ item: i.item || "", quantity: i.quantity || 1, unit: i.unit || "Pcs" }))
        : [{ item: "", quantity: 1, unit: "Pcs" }];

    } else if (type === "TI") {
      invoiceDate     = today();
      piTitle         = pi?.title || order?.title || "";
      docOrderType    = inferDocOrderType(
        pi?.orderType, wo?.orderType, order?.category, order?.title, pi?.title,
      );
      poNumber        = pi?.poNumber || "";
      poDate          = pi?.poDate ? new Date(pi.poDate).toISOString().split("T")[0] : null;
      currency        = pi?.currency || order?.currency || "INR";
      priceTerms      = pi?.priceTerms || "";
      swiftCode       = pi?.swiftCode || "";
      termsConditions = pi?.termsConditions || "";
      remarks         = pi?.remarks || "";
      discount        = pi?.discount || 0;
      totalAmountTitle = pi?.totalAmountTitle || "Total Amount";
      // First create / open: leave override empty (0 = auto). Do not prefill calculated total.
      totalAmountValue = 0;

      billToName      = pi?.billToName      || "";
      billToAddress   = pi?.billToAddress   || "";
      billToGSTNumber = pi?.billToGSTNumber || "";
      billToMobile    = pi?.billToMobile    || "";
      billToEmail     = pi?.billToEmail     || "";
      shipToName      = pi?.shipToName      || "";
      shipToAddress   = pi?.shipToAddress   || "";
      shipToGSTNumber = pi?.shipToGSTNumber || "";
      shipToMobile    = pi?.shipToMobile    || "";
      shipToEmail     = pi?.shipToEmail     || "";

      const piItems = pi?.items ?? [];
      const woItemsList = wo?.items ?? [];
      items = piItems.map((piItem, idx) => {
        const woItem  = woItemsList[idx];
        const price   = parseFloat(piItem.price ?? piItem.unitPrice ?? 0);
        const qty     = parseFloat(woItem?.quantity ?? piItem.quantity ?? 1);
        return { item: piItem.item || "", quantity: qty, unit: piItem.unit || "Pcs", unitPrice: price, hsCode: piItem.hsCode || "", total: parseFloat((qty * price).toFixed(2)) };
      });
      extraItems   = (pi?.extraItems ?? []).map(i => ({ ...i }));
      isOutOfIndia = pi?.isOutOfIndia || false;
      taxCountry   = pi?.country || (isOutOfIndia ? "Outside India" : "India");
      taxState     = pi?.customerState || "Rajasthan";
      taxSlab      = pi?.taxSlab || null;
      taxItems     = pi?.taxItems != null
        ? pi.taxItems.map(t => ({ item: t.item, percentage: t.percentage }))
        : [];
    }
    // Always recompute totals after init so display is immediately correct
    recompute();
  }

  // ── Item helpers ──────────────────────────────────────────────────────────
  function updateItemTotal(i) {
    items = items.map((it, idx) => {
      if (idx !== i) return it;
      const qty   = parseFloat(it.quantity)  || 0;
      const price = parseFloat(it.unitPrice) || 0;
      return { ...it, total: parseFloat((qty * price).toFixed(2)) };
    });
    recompute();
  }

  function addItem()      { items      = [...items,      { item: "", quantity: 1, unit: "Pcs", unitPrice: 0, hsCode: "", total: 0, ...(type === "PI" ? defaultCategory : {}) }]; recompute(); }
  function removeItem(i)  { items      = items.filter((_, idx) => idx !== i); recompute(); }
  function addExtra()     { extraItems = [...extraItems, { item: "", total: 0, taxable: true }]; recompute(); }
  function removeExtra(i) { extraItems = extraItems.filter((_, idx) => idx !== i); recompute(); }
  function addTax()       { taxItems   = [...taxItems,   { item: "", percentage: 0 }]; recompute(); }
  function removeTax(i)   { taxItems   = taxItems.filter((_, idx) => idx !== i); recompute(); }

  function applyTaxSlab() {
    if (taxCountry === "Outside India") {
      isOutOfIndia = true;
      taxItems = [];
    } else {
      isOutOfIndia = false;
      if (!taxSlab) { taxItems = []; recompute(); return; }
      const slab = Number(taxSlab);
      if (taxState === "Rajasthan") {
        taxItems = [
          { item: "CGST", percentage: slab / 2 },
          { item: "SGST", percentage: slab / 2 },
        ];
      } else {
        taxItems = [{ item: "IGST", percentage: slab }];
      }
    }
    recompute();
  }

  function toggleIndia(outOfIndia) {
    isOutOfIndia = outOfIndia;
    if (outOfIndia) {
      taxItems = [];
    } else {
      taxItems = [
        { item: "CGST", percentage: 9 },
        { item: "SGST", percentage: 9 },
        { item: "IGST", percentage: 18 },
      ];
    }
    recompute();
  }
  function addWoItem()    { woItems    = [...woItems,    { item: "", quantity: 1, unit: "Pcs" }]; }
  function removeWoItem(i){ woItems    = woItems.filter((_, idx) => idx !== i); }

  function shipToChange() {
    if (shipToSameAsBillTo) {
      shipToName = billToName; shipToAddress = billToAddress;
      shipToGSTNumber = billToGSTNumber; shipToMobile = billToMobile; shipToEmail = billToEmail;
    }
  }

  // ── Step navigation ───────────────────────────────────────────────────────
  function nextStep() {
    formErrors = {};
    // TI uses companySnapshot from PI — no companyId needed
    if (type !== "TI" && !companyId) { formErrors.company = "Company is required."; return; }

    if (type === "PI" && step === 1) {
      if (!docOrderType) { formErrors.orderType = "Order type is required."; return; }
    }

    if (type === "PI" && step === 2) {
      if (!items.length) { Swal.fire("Warning", "Add at least one item.", "warning"); return; }
      const emptyIdx = items.findIndex(i => !i.item.trim());
      if (emptyIdx !== -1) { Swal.fire("Warning", `Item #${emptyIdx + 1} has no description.`, "warning"); return; }
    }

    if (type === "WO" && step === 1) {
      if (!woOrderType) { formErrors.orderType = "Order type is required."; return; }
      if (!woItems.length) { Swal.fire("Warning", "Add at least one item.", "warning"); return; }
      if (!String(dispatchAddress || "").trim()) {
        Swal.fire("Warning", "Dispatch address is required.", "warning");
        return;
      }
      if (!String(dispatchPincode || "").trim()) {
        Swal.fire("Warning", "Dispatch pincode is required.", "warning");
        return;
      }
      if (woOrderType === "Machine" && (!siteLatitude || !siteLongitude)) {
        Swal.fire("Warning", "Pick the installation site on the map.", "warning");
        return;
      }
    }

    if (type === "TI" && step === 1) {
      if (!docOrderType) { formErrors.orderType = "Order type is required."; return; }
    }

    if (type === "TI" && step === 2) {
      if (!items.length) { Swal.fire("Warning", "Add at least one item.", "warning"); return; }
      const emptyIdx = items.findIndex(i => !i.item.trim());
      if (emptyIdx !== -1) { Swal.fire("Warning", `Item #${emptyIdx + 1} has no description.`, "warning"); return; }
    }

    step++;
  }
  function prevStep() { step--; }

  // ── Submit ────────────────────────────────────────────────────────────────
  async function submit() {
    formErrors = {};
    // TI uses companySnapshot from PI — no companyId needed
    if (type !== "TI" && !companyId) { formErrors.company = "Company is required."; return; }

    if (type !== "WO") {
      if (!docOrderType) { formErrors.orderType = "Order type is required."; return; }
      if (!items.length) { Swal.fire("Warning", "Add at least one item.", "warning"); return; }
      const emptyIdx = items.findIndex(i => !i.item.trim());
      if (emptyIdx !== -1) { Swal.fire("Warning", `Item #${emptyIdx + 1} has no description.`, "warning"); return; }
      if (effectiveTotal === 0) { Swal.fire("Warning", "Total amount cannot be zero.", "warning"); return; }
    }

    if (type === "WO") {
      if (!woOrderType) { formErrors.orderType = "Order type is required."; return; }
      if (!woItems.length) { Swal.fire("Warning", "Add at least one item.", "warning"); return; }
      const emptyIdx = woItems.findIndex(i => !i.item.trim());
      if (emptyIdx !== -1) { Swal.fire("Warning", `Item #${emptyIdx + 1} has no description.`, "warning"); return; }
      if (!String(dispatchAddress || "").trim()) {
        Swal.fire("Warning", "Dispatch address is required.", "warning");
        return;
      }
      if (!String(dispatchPincode || "").trim()) {
        Swal.fire("Warning", "Dispatch pincode is required.", "warning");
        return;
      }
      if (woOrderType === "Machine" && (!siteLatitude || !siteLongitude)) {
        Swal.fire("Warning", "Pick the installation site on the map.", "warning");
        return;
      }
    }

    loading = true;
    try {
      if      (type === "PI") await submitPI();
      else if (type === "WO") await submitWO();
      else                    await submitTI();
    } catch (e) {
      Swal.fire("Error!", e?.message || "An unexpected error occurred.", "error");
    } finally { loading = false; }
  }

  async function submitPI() {
    const payload = {
      orderId: order.id, companyId, selectedBankAccount,
      title: piTitle, currency,
      orderType: docOrderType,
      paymentMethod, status: piStatus, priceTerms, swiftCode,
      termsConditions, remarks,
      discount: Math.round(discount || 0),
      totalAmountTitle,
      totalAmountValue: Math.round(effectiveTotal || 0),
      items,
      extraItems,
      taxItems: taxItems.map(t => ({ ...t, total: taxItemTotal(t) })),
      isOutOfIndia,
      country: taxCountry, customerState: taxCountry === "India" ? taxState : null, taxSlab: taxSlab || null,
      billToName, billToAddress, billToGSTNumber, billToMobile, billToEmail,
      shipToName, shipToAddress, shipToGSTNumber, shipToMobile, shipToEmail,
      inCoterms, inCotermsBy,
    };
    if (invoiceDate) payload.invoiceDate = invoiceDate;
    if (poDate)      payload.poDate      = poDate;
    if (poNumber)    payload.poNumber    = poNumber;
    await authApiFetch(API_ROUTES.ORDER_PAYMENT, { method: "POST", data: JSON.stringify(payload) });
    await done("Proforma Invoice created successfully.");
  }

  async function submitWO() {
    const payload = {
      orderId: order.id, companyId,
      title: order.title || "",
      orderType: woOrderType,
      items: woItems, remarks: woRemarks,
      dispatchAddress, dispatchPincode, transporterName,
      siteLatitude: siteLatitude === "" ? null : Number(siteLatitude),
      siteLongitude: siteLongitude === "" ? null : Number(siteLongitude),
      siteCity: siteCity || null,
      siteState: siteState || null,
      packingType, packingCharges, inCoterms, inCotermsBy,
      paymentMethod: woPaymentMethod,
      installationEngineer,
      // Only include date/optional fields when they have a value
      ...(workOrderDate    && { workOrderDate }),

      ...(woPoNumber       && { poNumber: woPoNumber }),
      ...(installationDate && { installationDate }),
    };
    await authApiFetch(API_ROUTES.WORK_ORDER, { method: "POST", data: JSON.stringify(payload) });
    await done("Work Order created successfully.");
  }

  async function submitTI() {
    const piCompany   = pi?.company;
    const piSnap      = pi?.companySnapshot;
    const companySnapshot = piSnap?.name ? piSnap : {
      name: piCompany?.name, address: piCompany?.address,
      mobile: piCompany?.mobile, email: piCompany?.email,
      gstNumber: piCompany?.gstNumber, logo: piCompany?.logo,
    };
    const bankSnapshot = pi?.selectedBankAccount ?? {
      accountHolderName: piCompany?.accountHolderName,
      bankName: piCompany?.bankName,
      accountNumber: piCompany?.accountNumber,
      branchAddress: piCompany?.branchAddress,
      ifscCode: piCompany?.ifscCode,
      swiftCode: pi?.swiftCode ?? "",
    };
    const payload = {
      orderId: order.id, piId: pi?.id, workOrderId: wo?.id,
      companySnapshot, bankSnapshot,
      title: piTitle, currency,
      orderType: docOrderType,
      discount: Math.round(discount || 0),
      totalAmountTitle,
      totalAmountValue: Math.round(effectiveTotal || 0),
      items,
      extraItems,
      taxItems: taxItems.map(t => ({ ...t, total: taxItemTotal(t) })),
      priceTerms, swiftCode, termsConditions, remarks,
      isOutOfIndia,
      country: taxCountry, customerState: taxCountry === "India" ? taxState : null, taxSlab: taxSlab || null,
      billToName, billToAddress, billToGSTNumber, billToMobile, billToEmail,
      shipToName, shipToAddress, shipToGSTNumber, shipToMobile, shipToEmail,
      inCoterms, inCotermsBy,
      // Only send date fields when they have a value
      ...(invoiceDate && { invoiceDate }),
      ...(poNumber    && { poNumber }),
      ...(poDate      && { poDate }),
    };
    await authApiFetch(API_ROUTES.INVOICE, { method: "POST", data: JSON.stringify(payload) });
    await done("Tax Invoice created successfully.");
  }

  async function done(msg) {
    dispatch("close");
    dispatch("refresh");
    await Swal.fire({ icon: "success", title: "Success!", text: msg, timer: 1800, showConfirmButton: false });
  }

  function close() { dispatch("close"); }

  // ── View helpers ──────────────────────────────────────────────────────────
  function fmtDate(d) {
    if (!d) return "—";
    return new Date(d).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
  }
  function fmtRef(fy, no) {
    if (!fy || !no) return "—";
    const display = /[a-zA-Z]/.test(String(no)) ? String(no) : String(no).padStart(6, "0");
    return `${fy} / ${display}`;
  }
  function fmtCur(val, cur = "INR") {
    return new Intl.NumberFormat("en-IN", { style: "currency", currency: cur }).format(val || 0);
  }
  function resolvedTotal(doc) {
    if (!doc) return 0;
    if (doc.totalAmountValue) return doc.totalAmountValue;
    const iSub = (doc.items ?? []).reduce((s, i) => s + (i.total || 0), 0);
    const eSub = (doc.extraItems ?? []).reduce((s, i) => s + (i.total || 0), 0);
    const tSub = (doc.taxItems ?? []).reduce((s, t) => s + (t.total || 0), 0);
    return iSub + eSub - (doc.discount || 0) + tSub;
  }
</script>

{#if open}
  <!-- Backdrop -->
  <div class="fixed inset-0 z-[1055] bg-black/50" on:click={close} role="presentation"></div>

  <!-- Modal -->
  <div class="fixed inset-0 z-[1060] flex items-center justify-center p-3" role="dialog" aria-modal="true">
    <div
      class="bg-white rounded-xl shadow-2xl flex flex-col"
      style="width:100%; max-width:820px; max-height:92vh;"
      on:click|stopPropagation role="presentation"
    >

      <!-- ── Header ─────────────────────────────────────────────────────── -->
      <div class="flex items-center justify-between px-5 py-3 border-b border-gray-200 flex-shrink-0">
        <div class="flex items-center gap-2">
          <span class="badge text-xs font-bold px-2 py-1 rounded
            {type === 'PI' ? 'bg-blue-100 text-blue-700' : type === 'WO' ? 'bg-orange-100 text-orange-700' : 'bg-green-100 text-green-700'}">
            {type}
          </span>
          <h5 class="mb-0 fw-semibold text-sm">{modalTitle}</h5>
          {#if isView}
            <span class="badge bg-success text-white" style="font-size:10px;">Created</span>
          {:else}
            <span class="badge bg-secondary text-white" style="font-size:10px;">New</span>
          {/if}
        </div>
        <button class="btn-close" style="font-size:11px;" on:click={close}></button>
      </div>

      <!-- ── Step Indicator (create only) ──────────────────────────────── -->
      {#if isCreate}
        <div class="px-5 pt-3 pb-2 border-b border-gray-100 flex-shrink-0">
          <div class="d-flex align-items-center" style="gap:0;">
            {#each steps as s, i}
              <button type="button"
                class="d-flex align-items-center gap-2 border-0 bg-transparent py-0 flex-shrink-0"
                style="cursor:pointer; padding:0;"
                on:click={() => { if (i + 1 < step) step = i + 1; }}
              >
                <span class="d-flex align-items-center justify-content-center rounded-circle fw-bold flex-shrink-0"
                  style="width:26px;height:26px;font-size:12px;
                    background:{step === i+1 ? 'var(--bs-primary)' : step > i+1 ? '#198754' : '#dee2e6'};
                    color:{step >= i+1 ? '#fff' : '#6c757d'};">
                  {#if step > i+1}<i class="ti ti-check" style="font-size:12px;"></i>{:else}{i+1}{/if}
                </span>
                <span class="fw-semibold" style="font-size:12px; white-space:nowrap;
                  color:{step === i+1 ? 'var(--bs-primary)' : step > i+1 ? '#198754' : '#6c757d'};">
                  {s}
                </span>
              </button>
              {#if i < steps.length - 1}
                <div style="flex:1; height:2px; background:{step > i+1 ? '#198754' : '#dee2e6'}; margin:0 10px;"></div>
              {/if}
            {/each}
          </div>
        </div>
      {/if}

      <!-- ── Body ──────────────────────────────────────────────────────── -->
      <div class="flex-1 overflow-y-auto px-5 py-4">

        <!-- â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• VIEW MODE â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• -->
        {#if isView}
          {#if type === "PI" && pi}
            <div class="row g-3 mb-3">
              <div class="col-6 col-md-3"><div class="text-muted" style="font-size:11px;">PI Number</div><div class="fw-semibold font-mono">{fmtRef(pi.financialYear, pi.invoiceNo)}</div></div>
              <div class="col-6 col-md-3"><div class="text-muted" style="font-size:11px;">Date</div><div>{fmtDate(pi.invoiceDate)}</div></div>
              <div class="col-6 col-md-3"><div class="text-muted" style="font-size:11px;">Status</div><span class="badge {pi.status === 'Paid' ? 'bg-success' : pi.status === 'Partially Paid' ? 'bg-warning text-dark' : pi.status === 'To Pay' || pi.status === 'COD' ? 'bg-info' : 'bg-secondary'}">{pi.status}</span></div>
              <div class="col-6 col-md-3"><div class="text-muted" style="font-size:11px;">Total</div><div class="fw-bold text-success">{fmtCur(resolvedTotal(pi), pi.currency)}</div></div>
              {#if pi.orderType}<div class="col-6 col-md-3"><div class="text-muted" style="font-size:11px;">Order Type</div><div>{pi.orderType === "SpareParts" ? "Spare Parts" : pi.orderType}</div></div>{/if}
              {#if pi.poNumber}<div class="col-6 col-md-3"><div class="text-muted" style="font-size:11px;">PO Number</div><div class="font-mono">{pi.poNumber}</div></div>{/if}
              {#if pi.currency}<div class="col-6 col-md-3"><div class="text-muted" style="font-size:11px;">Currency</div><div>{pi.currency}</div></div>{/if}
              {#if pi.paymentMethod}<div class="col-6 col-md-3"><div class="text-muted" style="font-size:11px;">Payment</div><div>{pi.paymentMethod}</div></div>{/if}
            </div>
            {#if (pi.items || []).length}
              <div class="table-responsive mb-3">
                <table class="table table-sm table-bordered mb-0">
                  <thead class="table-light"><tr><th>Item</th><th class="text-center">Qty</th><th class="text-center">Unit</th><th class="text-end">Price</th><th class="text-end">Total</th></tr></thead>
                  <tbody>
                    {#each pi.items as it}
                      <tr><td>{it.item}{#if it.categoryName}<div class="text-muted small">{it.categoryName}</div>{/if}</td><td class="text-center">{it.quantity}</td><td class="text-center">{it.unit || "Pcs"}</td><td class="text-end">{fmtCur(it.price ?? it.unitPrice, pi.currency)}</td><td class="text-end fw-semibold">{fmtCur(it.total, pi.currency)}</td></tr>
                    {/each}
                  </tbody>
                </table>
              </div>
            {/if}
            {#if pi.billToName || pi.billToAddress}
              <div class="row g-3 mt-1" style="overflow:hidden;">
                <div class="col-12 col-md-6" style="min-width:0; overflow:hidden;">
                  <div class="fw-semibold small mb-1 text-primary"><i class="ti ti-file-invoice me-1"></i>Bill To</div>
                  <div style="font-size:12px; line-height:1.6; overflow-wrap:break-word; word-break:break-word;">
                    {#if pi.billToName}<div class="fw-medium">{pi.billToName}</div>{/if}
                    {#if pi.billToGSTNumber}<div class="text-muted">GST: {pi.billToGSTNumber}</div>{/if}
                    {#if pi.billToMobile}<div class="text-muted">{pi.billToMobile}</div>{/if}
                    {#if pi.billToEmail}<div class="text-muted">{pi.billToEmail}</div>{/if}
                    {#if pi.billToAddress}<div class="text-muted">{pi.billToAddress}</div>{/if}
                  </div>
                </div>
                <div class="col-12 col-md-6" style="min-width:0; overflow:hidden;">
                  <div class="fw-semibold small mb-1 text-success"><i class="ti ti-truck me-1"></i>Ship To</div>
                  <div style="font-size:12px; line-height:1.6; overflow-wrap:break-word; word-break:break-word;">
                    {#if pi.shipToName}<div class="fw-medium">{pi.shipToName}</div>{/if}
                    {#if pi.shipToGSTNumber}<div class="text-muted">GST: {pi.shipToGSTNumber}</div>{/if}
                    {#if pi.shipToMobile}<div class="text-muted">{pi.shipToMobile}</div>{/if}
                    {#if pi.shipToEmail}<div class="text-muted">{pi.shipToEmail}</div>{/if}
                    {#if pi.shipToAddress}<div class="text-muted">{pi.shipToAddress}</div>{/if}
                  </div>
                </div>
              </div>
            {/if}

          {:else if type === "WO" && wo}
            <div class="row g-3 mb-3">
              <div class="col-6 col-md-3"><div class="text-muted" style="font-size:11px;">WO Number</div><div class="fw-semibold font-mono">{wo.workOrderNo}</div></div>
              <div class="col-6 col-md-3"><div class="text-muted" style="font-size:11px;">Date</div><div>{fmtDate(wo.workOrderDate)}</div></div>
              {#if wo.orderNo}<div class="col-6 col-md-3"><div class="text-muted" style="font-size:11px;">Ref. No.</div><div class="font-mono">{wo.orderNo}</div></div>{/if}
              {#if wo.poNumber}<div class="col-6 col-md-3"><div class="text-muted" style="font-size:11px;">PO Number</div><div class="font-mono">{wo.poNumber}</div></div>{/if}
              {#if wo.dispatchAddress}<div class="col-12 col-md-6"><div class="text-muted" style="font-size:11px;">Dispatch Address</div><div>{wo.dispatchAddress} {wo.dispatchPincode || ""}</div></div>{/if}
              {#if wo.transporterName}<div class="col-6 col-md-3"><div class="text-muted" style="font-size:11px;">Transporter</div><div>{wo.transporterName}</div></div>{/if}
              {#if wo.packingType}<div class="col-6 col-md-3"><div class="text-muted" style="font-size:11px;">Packing</div><div>{wo.packingType}</div></div>{/if}
              {#if wo.installationEngineer}<div class="col-6 col-md-3"><div class="text-muted" style="font-size:11px;">Engineer</div><div>{wo.installationEngineer}</div></div>{/if}
              {#if wo.installationDate}<div class="col-6 col-md-3"><div class="text-muted" style="font-size:11px;">Installation Date</div><div>{fmtDate(wo.installationDate)}</div></div>{/if}
            </div>
            {#if (wo.items || []).length}
              <div class="table-responsive mb-3">
                <table class="table table-sm table-bordered mb-0">
                  <thead class="table-light"><tr><th>Item</th><th class="text-center">Qty</th><th class="text-center">Unit</th></tr></thead>
                  <tbody>
                    {#each wo.items as it}<tr><td>{it.item}</td><td class="text-center">{it.quantity}</td><td class="text-center">{it.unit || "Pcs"}</td></tr>{/each}
                  </tbody>
                </table>
              </div>
            {/if}
            {#if wo.remarks}<div class="mb-2"><div class="text-muted" style="font-size:11px;">Remarks</div><div class="text-sm">{wo.remarks}</div></div>{/if}

          {:else if type === "TI" && ti}
            <div class="row g-3 mb-3">
              <div class="col-6 col-md-3"><div class="text-muted" style="font-size:11px;">TI Number</div><div class="fw-semibold font-mono">{fmtRef(ti.financialYear, ti.invoiceNo)}</div></div>
              <div class="col-6 col-md-3"><div class="text-muted" style="font-size:11px;">Date</div><div>{fmtDate(ti.invoiceDate)}</div></div>
              <div class="col-6 col-md-3"><div class="text-muted" style="font-size:11px;">Status</div><span class="badge {ti.isLocked ? 'bg-danger' : 'bg-warning text-dark'}">{ti.isLocked ? "Locked" : "Draft"}</span></div>
              <div class="col-6 col-md-3"><div class="text-muted" style="font-size:11px;">Total</div><div class="fw-bold text-success">{fmtCur(resolvedTotal(ti), ti.currency)}</div></div>
              {#if ti.orderType}<div class="col-6 col-md-3"><div class="text-muted" style="font-size:11px;">Order Type</div><div>{ti.orderType === "SpareParts" ? "Spare Parts" : ti.orderType}</div></div>{/if}
              {#if ti.poNumber}<div class="col-6 col-md-3"><div class="text-muted" style="font-size:11px;">PO Number</div><div class="font-mono">{ti.poNumber}</div></div>{/if}
              {#if ti.currency}<div class="col-6 col-md-3"><div class="text-muted" style="font-size:11px;">Currency</div><div>{ti.currency}</div></div>{/if}
            </div>
            {#if (ti.items || []).length}
              <div class="table-responsive mb-3">
                <table class="table table-sm table-bordered mb-0">
                  <thead class="table-light"><tr><th>Item</th><th class="text-center">Qty</th><th class="text-center">Unit</th><th class="text-end">Total</th></tr></thead>
                  <tbody>
                    {#each ti.items as it}<tr><td>{it.item}</td><td class="text-center">{it.quantity}</td><td class="text-center">{it.unit || "Pcs"}</td><td class="text-end fw-semibold">{fmtCur(it.total, ti.currency)}</td></tr>{/each}
                  </tbody>
                </table>
              </div>
            {/if}
            {#if ti.billToName || ti.billToAddress}
              <div class="row g-3 mt-1" style="overflow:hidden;">
                <div class="col-12 col-md-6">
                  <div class="fw-semibold small mb-1 text-primary"><i class="ti ti-file-invoice me-1"></i>Bill To</div>
                  <div style="font-size:12px; line-height:1.5; word-break:break-word;">
                    {#if ti.billToName}<div class="fw-medium">{ti.billToName}</div>{/if}
                    {#if ti.billToGSTNumber}<div class="text-muted">GST: {ti.billToGSTNumber}</div>{/if}
                    {#if ti.billToMobile}<div class="text-muted">{ti.billToMobile}</div>{/if}
                    {#if ti.billToEmail}<div class="text-muted">{ti.billToEmail}</div>{/if}
                    {#if ti.billToAddress}<div class="text-muted">{ti.billToAddress}</div>{/if}
                  </div>
                </div>
                <div class="col-12 col-md-6">
                  <div class="fw-semibold small mb-1 text-success"><i class="ti ti-truck me-1"></i>Ship To</div>
                  <div style="font-size:12px; line-height:1.5; word-break:break-word;">
                    {#if ti.shipToName}<div class="fw-medium">{ti.shipToName}</div>{/if}
                    {#if ti.shipToGSTNumber}<div class="text-muted">GST: {ti.shipToGSTNumber}</div>{/if}
                    {#if ti.shipToMobile}<div class="text-muted">{ti.shipToMobile}</div>{/if}
                    {#if ti.shipToEmail}<div class="text-muted">{ti.shipToEmail}</div>{/if}
                    {#if ti.shipToAddress}<div class="text-muted">{ti.shipToAddress}</div>{/if}
                  </div>
                </div>
              </div>
            {/if}
          {/if}

        <!-- â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• CREATE MODE â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• -->
        {:else}

          <!-- â•â•â•â• PI STEPS â•â•â•â• -->
          {#if type === "PI"}

            <!-- Step 1: Basic Info & Bill/Ship To -->
            {#if step === 1}
              <div class="row g-3">
                <!-- Company -->
                <div class="col-md-4">
                  <label class="form-label fw-semibold" style="font-size:12px;">Company <span class="text-danger">*</span></label>
                  <select class="form-select form-select-sm" class:is-invalid={formErrors.company}
                    bind:value={companyId} on:change={(e) => companyChange(e.target.value)}>
                    <option value={null}>— Select Company —</option>
                    {#each companies as c}<option value={c.id}>{c.name}</option>{/each}
                  </select>
                  {#if formErrors.company}<div class="invalid-feedback">{formErrors.company}</div>{/if}
                </div>
                <div class="col-md-4">
                  <label class="form-label fw-semibold" style="font-size:12px;">Bank Account</label>
                  <select class="form-select form-select-sm" bind:value={selectedBankAccount}
                    on:change={(e) => bankAccountChange(selectedBankAccount)}>
                    <option value={null}>— Select Bank —</option>
                    {#each bankAccounts as b}<option value={b}>{bankLabel(b)}</option>{/each}
                  </select>
                </div>
                <div class="col-md-4">
                  <label class="form-label fw-semibold" style="font-size:12px;">Invoice Date</label>
                  <input type="date" class="form-control form-control-sm" bind:value={invoiceDate} />
                </div>
                <div class="col-md-4">
                  <label class="form-label fw-semibold" style="font-size:12px;">Order Type <span class="text-danger">*</span></label>
                  <select class="form-select form-select-sm" class:is-invalid={formErrors.orderType} bind:value={docOrderType}>
                    <option value="">— Select —</option>
                    <option value="Machine">Machine</option>
                    <option value="Abrasive">Abrasive</option>
                    <option value="SpareParts">SpareParts</option>
                  </select>
                  {#if formErrors.orderType}<div class="invalid-feedback">{formErrors.orderType}</div>{/if}
                </div>
                <div class="col-md-4">
                  <label class="form-label fw-semibold" style="font-size:12px;">PO Number</label>
                  <input type="text" class="form-control form-control-sm" bind:value={poNumber} placeholder="e.g. PO-2024-001" />
                </div>
                <div class="col-md-4">
                  <label class="form-label fw-semibold" style="font-size:12px;">PO Date</label>
                  <input type="date" class="form-control form-control-sm" bind:value={poDate} />
                </div>
                <div class="col-md-4">
                  <label class="form-label fw-semibold" style="font-size:12px;">Currency</label>
                  <select class="form-select form-select-sm" bind:value={currency}>
                    <option value="INR">INR — Indian Rupee (₹)</option>
                    <option value="USD">USD — US Dollar ($)</option>
                  </select>
                </div>
                <div class="col-md-4">
                  <label class="form-label fw-semibold" style="font-size:12px;">Payment Method</label>
                  <select class="form-select form-select-sm" bind:value={paymentMethod}>
                    <option value="Other">Other</option>
                    <option value="NEFT">NEFT</option>
                    <option value="RTGS">RTGS</option>
                    <option value="Cheque">Cheque</option>
                    <option value="Cash">Cash</option>
                    <option value="Wire Transfer">Wire Transfer</option>
                  </select>
                </div>
                <div class="col-md-4">
                  <label class="form-label fw-semibold" style="font-size:12px;">Status</label>
                  <select class="form-select form-select-sm" bind:value={piStatus}>
                    <option value="To Pay">To Pay</option>
                    <option value="COD">COD</option>
                    <option value="Paid">Paid</option>
                    <option value="Partially Paid">Partially Paid</option>
                  </select>
                </div>
                <div class="col-md-4">
                  <label class="form-label fw-semibold" style="font-size:12px;">Price Terms</label>
                  <input type="text" class="form-control form-control-sm" bind:value={priceTerms} placeholder="e.g. 30 days net" />
                </div>
                <div class="col-md-4">
                  <label class="form-label fw-semibold" style="font-size:12px;">Incoterms</label>
                  <select class="form-select form-select-sm" bind:value={inCoterms}>
                    <option value={null}>— Select —</option>
                    {#each inCotermsArray as c}<option>{c}</option>{/each}
                  </select>
                </div>
                <div class="col-md-4">
                  <label class="form-label fw-semibold" style="font-size:12px;">Incoterms By</label>
                  <select class="form-select form-select-sm" bind:value={inCotermsBy}>
                    <option value={null}>— Select —</option>
                    {#each piAllowedInCotermsBy as c}<option>{c}</option>{/each}
                  </select>
                </div>
              </div>

              <!-- Bill To / Ship To -->
              <div class="row g-0 border rounded mt-3 overflow-hidden">
                <div class="col-md-6 p-3 border-end">
                  <div class="fw-semibold small text-primary mb-2"><i class="ti ti-file-invoice me-1"></i>Bill To</div>
                  <div class="d-flex flex-column gap-2">
                    <input type="text" class="form-control form-control-sm" placeholder="Name" bind:value={billToName} />
                    <input type="text" class="form-control form-control-sm" placeholder="GST Number" bind:value={billToGSTNumber} />
                    <input type="email" class="form-control form-control-sm" placeholder="Email" bind:value={billToEmail} />
                    <input type="text" class="form-control form-control-sm" placeholder="Mobile" bind:value={billToMobile} />
                    <textarea class="form-control form-control-sm" rows="2" placeholder="Address" bind:value={billToAddress}></textarea>
                  </div>
                </div>
                <div class="col-md-6 p-3">
                  <div class="d-flex align-items-center justify-content-between mb-2">
                    <div class="fw-semibold small text-success"><i class="ti ti-truck me-1"></i>Ship To</div>
                    <label class="d-flex align-items-center gap-1 small mb-0" style="cursor:pointer;">
                      <input type="checkbox" bind:checked={shipToSameAsBillTo} on:change={shipToChange} />
                      <span class="text-muted">Same as Bill To</span>
                    </label>
                  </div>
                  <div class="d-flex flex-column gap-2">
                    <input type="text" class="form-control form-control-sm" placeholder="Name" bind:value={shipToName} disabled={shipToSameAsBillTo} />
                    <input type="text" class="form-control form-control-sm" placeholder="GST Number" bind:value={shipToGSTNumber} disabled={shipToSameAsBillTo} />
                    <input type="email" class="form-control form-control-sm" placeholder="Email" bind:value={shipToEmail} disabled={shipToSameAsBillTo} />
                    <input type="text" class="form-control form-control-sm" placeholder="Mobile" bind:value={shipToMobile} disabled={shipToSameAsBillTo} />
                    <textarea class="form-control form-control-sm" rows="2" placeholder="Address" bind:value={shipToAddress} disabled={shipToSameAsBillTo}></textarea>
                  </div>
                </div>
              </div>

            <!-- Step 2: Line Items -->
            {:else if step === 2}
              <div class="d-flex align-items-center justify-content-between mb-2">
                <span class="fw-semibold" style="font-size:13px;">Line Items <span class="badge bg-primary ms-1">{items.length}</span></span>
                <button type="button" class="btn btn-sm btn-outline-primary" on:click={addItem}><i class="ti ti-plus me-1"></i>Add Item</button>
              </div>
              <div class="table-responsive">
                <table class="table table-sm table-bordered mb-0">
                  <thead class="table-light">
                    <tr>
                      <th class="text-center" style="width:36px;">#</th>
                      <th>Item Description</th>
                      <th class="text-center" style="width:70px;">Qty</th>
                      <th class="text-center" style="width:90px;">Unit</th>
                      <th class="text-center" style="width:100px;">Unit Price</th>
                      <th style="width:100px;">HS Code</th>
                      <th class="text-end" style="width:90px;">Total</th>
                      <th style="width:36px;"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {#each items as item, i}
                      <tr>
                        <td class="text-center text-muted small align-middle">{i+1}</td>
                        <td class="p-1">
                          <input type="text" class="form-control form-control-sm border-0 shadow-none" bind:value={item.item} placeholder="Item description" />
                          <PiItemCategorySelect bind:categoryId={item.categoryId} bind:categoryName={item.categoryName}
                            selectClass="form-select form-select-sm mt-1" />
                        </td>
                        <td class="p-1"><input type="number" class="form-control form-control-sm border-0 shadow-none text-center" min="0" bind:value={item.quantity} on:input={() => updateItemTotal(i)} /></td>
                        <td class="p-1"><select class="form-select form-select-sm border-0 shadow-none" bind:value={item.unit}>{#each unitOptions as u}<option>{u}</option>{/each}</select></td>
                        <td class="p-1"><input type="number" class="form-control form-control-sm border-0 shadow-none text-end" min="0" step="0.01" bind:value={item.unitPrice} on:input={() => updateItemTotal(i)} /></td>
                        <td class="p-1"><input type="text" class="form-control form-control-sm border-0 shadow-none" bind:value={item.hsCode} placeholder="HS Code" /></td>
                        <td class="text-end fw-semibold align-middle px-2">{(item.total || 0).toFixed(2)}</td>
                        <td class="text-center align-middle p-1">
                          <button type="button" class="btn btn-sm btn-icon btn-soft-danger rounded-pill" on:click={() => removeItem(i)}><i class="ti ti-trash"></i></button>
                        </td>
                      </tr>
                    {:else}
                      <tr><td colspan="8" class="text-center text-muted py-3">No items — click Add Item</td></tr>
                    {/each}
                    <tr class="table-light">
                      <td colspan="6" class="text-end fw-semibold px-3 py-2">Subtotal</td>
                      <td class="text-end fw-bold px-2">{itemsSubtotal.toFixed(2)}</td>
                      <td></td>
                    </tr>
                  </tbody>
                </table>
              </div>

            <!-- Step 3: Charges, Tax & Notes -->
            {:else if step === 3}
              <div class="row g-3">
                <!-- Extra Charges -->
                <div class="col-md-6">
                  <div class="border rounded p-2">
                  <div class="d-flex align-items-center justify-content-between mb-2">
                    <span class="fw-semibold small text-uppercase text-muted">Extra Charges</span>
                    <button type="button" class="btn btn-xs btn-outline-secondary" on:click={addExtra}><i class="ti ti-plus me-1"></i>Add</button>
                  </div>
                  {#if !extraItems.length}
                    <div class="text-muted small fst-italic py-1">No extra charges</div>
                  {:else}
                    <table class="table table-sm table-bordered mb-0">
                      <thead class="table-light"><tr><th>Charge</th><th class="text-end" style="width:90px;">Amount</th><th class="text-center" style="width:56px;">Taxable</th><th style="width:36px;"></th></tr></thead>
                      <tbody>
                        {#each extraItems as ei, i}
                          <tr>
                            <td class="p-1"><input type="text" class="form-control form-control-sm border-0 shadow-none" bind:value={ei.item} placeholder="e.g. Freight" /></td>
                            <td class="p-1"><input type="number" class="form-control form-control-sm border-0 shadow-none text-end" min="0" step="0.01" bind:value={ei.total} on:input={recompute} /></td>
                            <td class="p-1 text-center"><input type="checkbox" checked={ei.taxable !== false} on:change={(e) => { ei.taxable = e.target.checked; recompute(); }} title="Include in taxable value" /></td>
                            <td class="p-1 text-center"><button type="button" class="btn btn-sm text-danger" on:click={() => removeExtra(i)}><i class="ti ti-x"></i></button></td>
                          </tr>
                        {/each}
                      </tbody>
                    </table>
                  {/if}
                  </div>
                </div>
                <!-- Tax Items -->
                <div class="col-md-6">
                  <div class="border rounded p-2">
                  <div class="d-flex align-items-center justify-content-between mb-2 flex-wrap gap-1">
                    <span class="fw-semibold small text-uppercase text-muted">Tax Items</span>
                    {#if !isOutOfIndia && taxItems.length > 0}
                    <button type="button" class="btn btn-xs btn-outline-secondary" on:click={addTax}><i class="ti ti-plus me-1"></i>Add</button>
                    {/if}
                  </div>
                  <!-- Country + State + Slab selectors -->
                  <div class="d-flex align-items-center gap-1 mb-2 flex-wrap">
                    <span class="fw-semibold small text-muted">Tax Region :</span>
                  </div>
                  <div class="row g-1 mb-2">
                    <div class="col-12 col-sm-6">
                      <select class="form-select form-select-sm" bind:value={taxCountry} on:change={applyTaxSlab}>
                        <option value="India">India</option>
                        <option value="Outside India">Outside India</option>
                      </select>
                    </div>
                    {#if taxCountry === "India"}
                    <div class="col-12 col-sm-6">
                      <select class="form-select form-select-sm" bind:value={taxState} on:change={applyTaxSlab}>
                        {#each indianStates as s}
                          <option value={s}>{s}</option>
                        {/each}
                      </select>
                    </div>
                    {/if}
                  </div>
                  {#if taxCountry === "India"}
                  <div class="d-flex gap-1 flex-wrap mb-2">
                    {#each [5, 12, 18, 28] as slab}
                      <button type="button"
                        class="btn btn-sm {taxSlab === slab ? 'btn-primary' : 'btn-outline-secondary'}"
                        style="min-width:48px;font-size:11px;"
                        on:click={() => { taxSlab = slab; applyTaxSlab(); }}>
                        {slab}%
                      </button>
                    {/each}
                    {#if taxSlab}
                    <button type="button" class="btn btn-sm btn-outline-danger" style="font-size:11px;"
                      on:click={() => { taxSlab = null; taxItems = []; recompute(); }}>
                      <i class="ti ti-x"></i>
                    </button>
                    {/if}
                  </div>
                  {/if}
                  {#if isOutOfIndia}
                    <div class="d-flex align-items-center justify-content-center p-3 rounded"
                      style="background:#fff3cd;border:1px dashed #ffc107;color:#856404;">
                      <i class="ti ti-world-off me-2"></i>
                      <span style="font-size:12px;font-weight:600;">Tax not applicable (Export)</span>
                    </div>
                  {:else if taxItems.length > 0}
                    <table class="table table-sm table-bordered mb-0">
                      <thead class="table-light"><tr><th>Tax</th><th class="text-center" style="width:80px;">Rate %</th><th class="text-end" style="width:90px;">Amount</th><th style="width:36px;"></th></tr></thead>
                      <tbody>
                        {#each taxItems as t, i}
                          <tr>
                            <td class="p-1"><input type="text" class="form-control form-control-sm border-0 shadow-none" bind:value={t.item} placeholder="CGST / IGST" /></td>
                            <td class="p-1"><input type="number" class="form-control form-control-sm border-0 shadow-none text-center" min="0" max="100" step="0.5" bind:value={t.percentage} on:input={recompute} /></td>
                            <td class="p-1 text-end fw-semibold align-middle small">{taxItemTotal(t).toFixed(2)}</td>
                            <td class="p-1 text-center"><button type="button" class="btn btn-sm text-danger" on:click={() => removeTax(i)}><i class="ti ti-x"></i></button></td>
                          </tr>
                        {/each}
                      </tbody>
                    </table>
                  {:else}
                    <div class="text-muted text-center p-2" style="font-size:12px;">Select a tax slab above to auto-fill</div>
                  {/if}
                  </div>
                </div>

                <!-- Discount + Total Label + Total Override + Grand Total -->
                <div class="col-12">
                  <div class="row g-2">
                    <div class="col-md-3">
                      <label class="form-label fw-semibold" style="font-size:12px;">Discount ({currencySymbol})</label>
                      <input type="number" min="0" step="0.01" class="form-control form-control-sm" bind:value={discount} on:input={recompute} />
                    </div>
                    <div class="col-md-3">
                      <label class="form-label fw-semibold" style="font-size:12px;">Total Label</label>
                      <input type="text" class="form-control form-control-sm" bind:value={totalAmountTitle} placeholder="Total Amount" />
                    </div>
                    <div class="col-md-3">
                      <label class="form-label fw-semibold" style="font-size:12px;">Total Override <span class="text-muted fw-normal">(0 = auto)</span></label>
                      <div class="input-group input-group-sm">
                        <span class="input-group-text">{currencySymbol}</span>
                        <input type="number" min="0" step="0.01" class="form-control" bind:value={totalAmountValue} />
                      </div>
                    </div>
                    <div class="col-md-3 d-flex align-items-end justify-content-end pb-1">
                      <div class="text-end">
                        <div class="text-muted" style="font-size:11px;">{totalAmountTitle || "Grand Total"}</div>
                        <div class="fw-bold text-success fs-5">{currencySymbol} {(effectiveTotal || 0).toLocaleString("en-IN")}</div>
                      </div>
                    </div>
                  </div>
                </div>

                <!-- Notes & Terms -->
                <div class="col-md-6">
                  <label class="form-label fw-semibold" style="font-size:12px;">Remarks</label>
                  <QuillEditor bind:value={remarks} placeholder="Additional remarks..." height="120px"
                    on:change={(e) => (remarks = e.detail)} />
                </div>
                <div class="col-md-6">
                  <label class="form-label fw-semibold" style="font-size:12px;">Terms & Conditions</label>
                  <QuillEditor bind:value={termsConditions} placeholder="Terms and conditions..." height="120px"
                    on:change={(e) => (termsConditions = e.detail)} />
                </div>
              </div>
            {/if}

          <!-- â•â•â•â• WO STEPS â•â•â•â• -->
          {:else if type === "WO"}

            <!-- Step 1: Basic Info & Logistics -->
            {#if step === 1}
              <div class="fw-semibold small text-uppercase text-muted mb-2">Basic Information</div>
              <div class="row g-3 mb-3">
                <div class="col-md-4">
                  <label class="form-label fw-semibold" style="font-size:12px;">Company <span class="text-danger">*</span></label>
                  <select
                    class="form-select form-select-sm"
                    class:is-invalid={formErrors.company}
                    bind:value={companyId}
                    on:change={(e) => companyChange(e.target.value)}>
                    <option value={null}>— Select Company —</option>
                    {#each companies as c}<option value={c.id}>{c.name}</option>{/each}
                  </select>
                  {#if formErrors.company}<div class="invalid-feedback">{formErrors.company}</div>{/if}
                </div>
                <div class="col-md-4">
                  <label class="form-label fw-semibold" style="font-size:12px;">WO No. <span class="text-muted">(Auto)</span></label>
                  <input type="text" class="form-control form-control-sm bg-light text-muted" readonly value={woNoPreview} placeholder="Select company first" />
                </div>
                <div class="col-md-4">
                  <label class="form-label fw-semibold" style="font-size:12px;">Work Order Date</label>
                  <input type="date" class="form-control form-control-sm" bind:value={workOrderDate} />
                </div>
                <div class="col-md-4">
                  <label class="form-label fw-semibold" style="font-size:12px;">Order Type <span class="text-danger">*</span></label>
                  <select class="form-select form-select-sm" class:is-invalid={formErrors.orderType} bind:value={woOrderType}>
                    <option value="">— Select —</option>
                    <option value="Machine">Machine</option>
                    <option value="Abrasive">Abrasive</option>
                    <option value="SpareParts">SpareParts</option>
                  </select>
                  {#if formErrors.orderType}<div class="invalid-feedback">{formErrors.orderType}</div>{/if}
                </div>

                <div class="col-md-4">
                  <label class="form-label fw-semibold" style="font-size:12px;">PO Number</label>
                  <input type="text" class="form-control form-control-sm" bind:value={woPoNumber} placeholder="PO Number" />
                </div>
              </div>

              <div class="fw-semibold small text-uppercase text-muted mb-2">Dispatch & Logistics</div>
              <div class="row g-3 mb-3">
                <div class="col-md-6">
                  <label class="form-label fw-semibold" style="font-size:12px;">Dispatch Address <span class="text-danger">*</span></label>
                  <input type="text" class="form-control form-control-sm" bind:value={dispatchAddress} placeholder="Dispatch address" />
                </div>
                <div class="col-md-3">
                  <label class="form-label fw-semibold" style="font-size:12px;">Dispatch Pincode <span class="text-danger">*</span></label>
                  <input type="text" class="form-control form-control-sm" bind:value={dispatchPincode} placeholder="Pincode" />
                </div>
                {#if woOrderType === "Machine"}
                  <div class="col-12">
                    <WoSiteLocation
                      bind:latitude={siteLatitude}
                      bind:longitude={siteLongitude}
                      bind:city={siteCity}
                      bind:state={siteState}
                      bind:address={dispatchAddress}
                      bind:pincode={dispatchPincode}
                      addressHint={dispatchAddress || shipToAddress}
                    />
                  </div>
                {/if}
                <div class="col-md-3">
                  <label class="form-label fw-semibold" style="font-size:12px;">Transporter</label>
                  <input type="text" class="form-control form-control-sm" bind:value={transporterName} placeholder="Transporter name" />
                </div>
                <div class="col-md-3">
                  <label class="form-label fw-semibold" style="font-size:12px;">Packing Type</label>
                  <select class="form-select form-select-sm" bind:value={packingType}>
                    <option value={null}>— Select —</option>
                    <option value="Bubble Wrap">Bubble Wrap</option>
                    <option value="Wooden Packing">Wooden Packing</option>
                  </select>
                </div>
                {#if packingType === "Wooden Packing"}
                  <div class="col-md-3">
                    <label class="form-label fw-semibold" style="font-size:12px;">Packing Charges</label>
                    <select class="form-select form-select-sm" bind:value={packingCharges}>
                      <option value={null}>— Select —</option>
                      <option value="Paid">Paid</option>
                      <option value="Unpaid">Unpaid</option>
                    </select>
                  </div>
                {/if}
                <div class="col-md-3">
                  <label class="form-label fw-semibold" style="font-size:12px;">Incoterms</label>
                  <select class="form-select form-select-sm" bind:value={inCoterms}>
                    <option value={null}>— Select —</option>
                    {#each inCotermsArray as c}<option>{c}</option>{/each}
                  </select>
                </div>
                <div class="col-md-3">
                  <label class="form-label fw-semibold" style="font-size:12px;">Incoterms By</label>
                  <select class="form-select form-select-sm" bind:value={inCotermsBy}>
                    <option value={null}>— Select —</option>
                    {#if inCoterms === "Outside India"}
                      {#each inCotermsOutsideArray as c}<option>{c}</option>{/each}
                    {:else}
                      {#each inCotermsInArray as c}<option>{c}</option>{/each}
                    {/if}
                  </select>
                </div>
                <div class="col-md-3">
                  <label class="form-label fw-semibold" style="font-size:12px;">Payment Method</label>
                  <select class="form-select form-select-sm" bind:value={woPaymentMethod}>
                    <option value={null}>— Select —</option>
                    {#each paymentMethodArray as m}<option>{m}</option>{/each}
                  </select>
                </div>
              </div>

              <div class="fw-semibold small text-uppercase text-muted mb-2">Installation</div>
              <div class="row g-3">
                <div class="col-md-4">
                  <label class="form-label fw-semibold" style="font-size:12px;">Installation Engineer</label>
                  <input type="text" class="form-control form-control-sm" bind:value={installationEngineer} placeholder="Engineer name" />
                </div>
                <div class="col-md-4">
                  <label class="form-label fw-semibold" style="font-size:12px;">Installation Date</label>
                  <input type="date" class="form-control form-control-sm" bind:value={installationDate} />
                </div>
              </div>

            <!-- Step 2: Items & Remarks -->
            {:else if step === 2}
              <div class="d-flex align-items-center justify-content-between mb-2">
                <span class="fw-semibold" style="font-size:13px;">Items <span class="badge bg-primary ms-1">{woItems.length}</span></span>
                <button type="button" class="btn btn-sm btn-outline-primary" on:click={addWoItem}><i class="ti ti-plus me-1"></i>Add Item</button>
              </div>
              <div class="table-responsive mb-3">
                <table class="table table-sm table-bordered mb-0">
                  <thead class="table-light">
                    <tr>
                      <th class="text-center" style="width:36px;">#</th>
                      <th>Item Description</th>
                      <th class="text-center" style="width:80px;">Qty</th>
                      <th class="text-center" style="width:100px;">Unit</th>
                      <th style="width:36px;"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {#each woItems as item, i}
                      <tr>
                        <td class="text-center text-muted small align-middle">{i+1}</td>
                        <td class="p-1"><input type="text" class="form-control form-control-sm border-0 shadow-none" bind:value={item.item} placeholder="Item description" /></td>
                        <td class="p-1"><input type="number" class="form-control form-control-sm border-0 shadow-none text-center" min="0" bind:value={item.quantity} /></td>
                        <td class="p-1"><select class="form-select form-select-sm border-0 shadow-none" bind:value={item.unit}>{#each unitOptions as u}<option>{u}</option>{/each}</select></td>
                        <td class="text-center align-middle p-1">
                          <button type="button" class="btn btn-sm btn-icon btn-soft-danger rounded-pill" on:click={() => removeWoItem(i)}><i class="ti ti-trash"></i></button>
                        </td>
                      </tr>
                    {:else}
                      <tr><td colspan="5" class="text-center text-muted py-3">No items — click Add Item</td></tr>
                    {/each}
                  </tbody>
                </table>
              </div>
              <div>
                <label class="form-label fw-semibold" style="font-size:12px;">Remarks</label>
                <textarea class="form-control form-control-sm" rows="3" bind:value={woRemarks} placeholder="Additional remarks..."></textarea>
              </div>
            {/if}

          <!-- â•â•â•â• TI STEPS â•â•â•â• -->
          {:else if type === "TI"}

            <!-- Step 1: Invoice Info & Bill/Ship To -->
            {#if step === 1}
              <!-- PI + WO reference banner -->
              {#if pi && wo}
                <div class="alert alert-info py-2 px-3 mb-3 d-flex align-items-center gap-3 flex-wrap" style="font-size:12px;">
                  <i class="ti ti-info-circle"></i>
                  <span>Pre-filled from <strong>PI {pi.financialYear}/{String(pi.invoiceNo).padStart(6,"0")}</strong> &amp; <strong>WO {wo.workOrderNo}</strong>. Quantities from Work Order, prices from PI.</span>
                </div>
              {/if}
              <div class="row g-3">
                <div class="col-md-4">
                  <label class="form-label fw-semibold" style="font-size:12px;">Invoice Date</label>
                  <input type="date" class="form-control form-control-sm" bind:value={invoiceDate} />
                </div>
                <div class="col-md-4">
                  <label class="form-label fw-semibold" style="font-size:12px;">Order Type <span class="text-danger">*</span></label>
                  <select class="form-select form-select-sm" class:is-invalid={formErrors.orderType} bind:value={docOrderType}>
                    <option value="">— Select —</option>
                    <option value="Machine">Machine</option>
                    <option value="Abrasive">Abrasive</option>
                    <option value="SpareParts">SpareParts</option>
                  </select>
                  {#if formErrors.orderType}<div class="invalid-feedback">{formErrors.orderType}</div>{/if}
                </div>
                <div class="col-md-4">
                  <label class="form-label fw-semibold" style="font-size:12px;">Title</label>
                  <input type="text" class="form-control form-control-sm" bind:value={piTitle} placeholder="Invoice title" />
                </div>
                <div class="col-md-4">
                  <label class="form-label fw-semibold" style="font-size:12px;">PO Number</label>
                  <input type="text" class="form-control form-control-sm" bind:value={poNumber} placeholder="Purchase order number" />
                </div>
                <div class="col-md-4">
                  <label class="form-label fw-semibold" style="font-size:12px;">Currency</label>
                  <select class="form-select form-select-sm" bind:value={currency}>
                    <option value="INR">INR — Indian Rupee (₹)</option>
                    <option value="USD">USD — US Dollar ($)</option>
                  </select>
                </div>
                <div class="col-md-4">
                  <label class="form-label fw-semibold" style="font-size:12px;">Price Terms</label>
                  <input type="text" class="form-control form-control-sm" bind:value={priceTerms} placeholder="e.g. 30 days net" />
                </div>
                <div class="col-md-4">
                  <label class="form-label fw-semibold" style="font-size:12px;">Incoterms</label>
                  <select class="form-select form-select-sm" bind:value={inCoterms}>
                    <option value={null}>— Select —</option>
                    {#each inCotermsArray as c}<option>{c}</option>{/each}
                  </select>
                </div>
                <div class="col-md-4">
                  <label class="form-label fw-semibold" style="font-size:12px;">Incoterms By</label>
                  <select class="form-select form-select-sm" bind:value={inCotermsBy}>
                    <option value={null}>— Select —</option>
                    {#if inCoterms === "Outside India"}
                      {#each inCotermsOutsideArray as c}<option>{c}</option>{/each}
                    {:else}
                      {#each inCotermsInArray as c}<option>{c}</option>{/each}
                    {/if}
                  </select>
                </div>
                <div class="col-md-6">
                  <label class="form-label fw-semibold" style="font-size:12px;">Remarks</label>
                  <QuillEditor bind:value={remarks} placeholder="Additional remarks..." height="100px"
                    on:change={(e) => (remarks = e.detail)} />
                </div>
                <div class="col-md-6">
                  <label class="form-label fw-semibold" style="font-size:12px;">Terms & Conditions</label>
                  <QuillEditor bind:value={termsConditions} placeholder="Terms and conditions..." height="100px"
                    on:change={(e) => (termsConditions = e.detail)} />
                </div>
              </div>

              <!-- Bill To / Ship To -->
              <div class="row g-0 border rounded mt-3 overflow-hidden">
                <div class="col-md-6 p-3 border-end">
                  <div class="fw-semibold small text-primary mb-2"><i class="ti ti-file-invoice me-1"></i>Bill To</div>
                  <div class="d-flex flex-column gap-2">
                    <input type="text" class="form-control form-control-sm" placeholder="Name" bind:value={billToName} />
                    <input type="text" class="form-control form-control-sm" placeholder="GST Number" bind:value={billToGSTNumber} />
                    <input type="email" class="form-control form-control-sm" placeholder="Email" bind:value={billToEmail} />
                    <input type="text" class="form-control form-control-sm" placeholder="Mobile" bind:value={billToMobile} />
                    <textarea class="form-control form-control-sm" rows="2" placeholder="Address" bind:value={billToAddress}></textarea>
                  </div>
                </div>
                <div class="col-md-6 p-3">
                  <div class="d-flex align-items-center justify-content-between mb-2">
                    <div class="fw-semibold small text-success"><i class="ti ti-truck me-1"></i>Ship To</div>
                    <label class="d-flex align-items-center gap-1 small mb-0" style="cursor:pointer;">
                      <input type="checkbox" bind:checked={shipToSameAsBillTo} on:change={shipToChange} />
                      <span class="text-muted">Same as Bill To</span>
                    </label>
                  </div>
                  <div class="d-flex flex-column gap-2">
                    <input type="text" class="form-control form-control-sm" placeholder="Name" bind:value={shipToName} disabled={shipToSameAsBillTo} />
                    <input type="text" class="form-control form-control-sm" placeholder="GST Number" bind:value={shipToGSTNumber} disabled={shipToSameAsBillTo} />
                    <input type="email" class="form-control form-control-sm" placeholder="Email" bind:value={shipToEmail} disabled={shipToSameAsBillTo} />
                    <input type="text" class="form-control form-control-sm" placeholder="Mobile" bind:value={shipToMobile} disabled={shipToSameAsBillTo} />
                    <textarea class="form-control form-control-sm" rows="2" placeholder="Address" bind:value={shipToAddress} disabled={shipToSameAsBillTo}></textarea>
                  </div>
                </div>
              </div>

            <!-- Step 2: Items, Charges & Tax -->
            {:else if step === 2}
              <div class="d-flex align-items-center justify-content-between mb-2">
                <span class="fw-semibold" style="font-size:13px;">Line Items <span class="badge bg-primary ms-1">{items.length}</span></span>
                <button type="button" class="btn btn-sm btn-outline-primary" on:click={addItem}><i class="ti ti-plus me-1"></i>Add Item</button>
              </div>
              <div class="table-responsive mb-3">
                <table class="table table-sm table-bordered mb-0">
                  <thead class="table-light">
                    <tr>
                      <th class="text-center" style="width:36px;">#</th>
                      <th>Item Description</th>
                      <th class="text-center" style="width:70px;">Qty</th>
                      <th class="text-center" style="width:90px;">Unit</th>
                      <th class="text-center" style="width:100px;">Unit Price</th>
                      <th style="width:100px;">HS Code</th>
                      <th class="text-end" style="width:90px;">Total</th>
                      <th style="width:36px;"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {#each items as item, i}
                      <tr>
                        <td class="text-center text-muted small align-middle">{i+1}</td>
                        <td class="p-1"><input type="text" class="form-control form-control-sm border-0 shadow-none" bind:value={item.item} placeholder="Item description" /></td>
                        <td class="p-1"><input type="number" class="form-control form-control-sm border-0 shadow-none text-center" min="0" bind:value={item.quantity} on:input={() => updateItemTotal(i)} /></td>
                        <td class="p-1"><select class="form-select form-select-sm border-0 shadow-none" bind:value={item.unit}>{#each unitOptions as u}<option>{u}</option>{/each}</select></td>
                        <td class="p-1"><input type="number" class="form-control form-control-sm border-0 shadow-none text-end" min="0" step="0.01" bind:value={item.unitPrice} on:input={() => updateItemTotal(i)} /></td>
                        <td class="p-1"><input type="text" class="form-control form-control-sm border-0 shadow-none" bind:value={item.hsCode} placeholder="HS Code" /></td>
                        <td class="text-end fw-semibold align-middle px-2">{(item.total || 0).toFixed(2)}</td>
                        <td class="text-center align-middle p-1"><button type="button" class="btn btn-sm btn-icon btn-soft-danger rounded-pill" on:click={() => removeItem(i)}><i class="ti ti-trash"></i></button></td>
                      </tr>
                    {:else}
                      <tr><td colspan="8" class="text-center text-muted py-3">No items</td></tr>
                    {/each}
                    <tr class="table-light"><td colspan="6" class="text-end fw-semibold px-3 py-2">Subtotal</td><td class="text-end fw-bold px-2">{itemsSubtotal.toFixed(2)}</td><td></td></tr>
                  </tbody>
                </table>
              </div>

              <div class="row g-3">
                <!-- Extra Charges -->
                <div class="col-md-5">
                  <div class="border rounded p-2">
                  <div class="d-flex align-items-center justify-content-between mb-2">
                    <span class="fw-semibold small text-uppercase text-muted">Extra Charges</span>
                    <button type="button" class="btn btn-xs btn-outline-secondary" on:click={addExtra}><i class="ti ti-plus me-1"></i>Add</button>
                  </div>
                  {#if !extraItems.length}
                    <div class="text-muted small fst-italic py-1">No extra charges</div>
                  {:else}
                    <table class="table table-sm table-bordered mb-0">
                      <thead class="table-light"><tr><th>Charge</th><th class="text-end" style="width:90px;">Amount</th><th class="text-center" style="width:56px;">Taxable</th><th style="width:36px;"></th></tr></thead>
                      <tbody>
                        {#each extraItems as ei, i}
                          <tr>
                            <td class="p-1"><input type="text" class="form-control form-control-sm border-0 shadow-none" bind:value={ei.item} placeholder="e.g. Freight" /></td>
                            <td class="p-1"><input type="number" class="form-control form-control-sm border-0 shadow-none text-end" min="0" step="0.01" bind:value={ei.total} on:input={recompute} /></td>
                            <td class="p-1 text-center"><input type="checkbox" checked={ei.taxable !== false} on:change={(e) => { ei.taxable = e.target.checked; recompute(); }} title="Include in taxable value" /></td>
                            <td class="p-1 text-center"><button type="button" class="btn btn-sm text-danger" on:click={() => removeExtra(i)}><i class="ti ti-x"></i></button></td>
                          </tr>
                        {/each}
                      </tbody>
                    </table>
                  {/if}
                  </div>
                </div>
                <!-- Tax Items -->
                <div class="col-md-7">
                  <div class="border rounded p-2">
                  <div class="d-flex align-items-center justify-content-between mb-2 flex-wrap gap-1">
                    <span class="fw-semibold small text-uppercase text-muted">Tax Items</span>
                    <div class="d-flex align-items-center gap-2">
                      <span class="fw-semibold small text-muted">Tax Region :</span>
                      <label class="d-flex align-items-center gap-1 mb-0" style="cursor:pointer;font-size:11px;">
                        <input type="radio" name="tiIndiaType" checked={!isOutOfIndia} on:change={() => toggleIndia(false)} />
                        <span style="color:#2e7d32;font-weight:600;">In India</span>
                      </label>
                      <label class="d-flex align-items-center gap-1 mb-0" style="cursor:pointer;font-size:11px;">
                        <input type="radio" name="tiIndiaType" checked={isOutOfIndia} on:change={() => toggleIndia(true)} />
                        <span style="color:#856404;font-weight:600;">Out of India</span>
                      </label>
                      {#if !isOutOfIndia}
                      <button type="button" class="btn btn-xs btn-outline-secondary" on:click={addTax}><i class="ti ti-plus me-1"></i>Add</button>
                      {/if}
                    </div>
                  </div>
                  {#if isOutOfIndia}
                    <div class="d-flex align-items-center justify-content-center p-3 rounded"
                      style="background:#fff3cd;border:1px dashed #ffc107;color:#856404;">
                      <i class="ti ti-world-off me-2"></i>
                      <span style="font-size:12px;font-weight:600;">Tax not applicable (Export)</span>
                    </div>
                  {:else}
                    <table class="table table-sm table-bordered mb-0">
                      <thead class="table-light"><tr><th>Tax</th><th class="text-center" style="width:80px;">Rate %</th><th class="text-end" style="width:90px;">Amount</th><th style="width:36px;"></th></tr></thead>
                      <tbody>
                        {#each taxItems as t, i}
                          <tr>
                            <td class="p-1"><input type="text" class="form-control form-control-sm border-0 shadow-none" bind:value={t.item} placeholder="CGST / IGST" /></td>
                            <td class="p-1"><input type="number" class="form-control form-control-sm border-0 shadow-none text-center" min="0" max="100" step="0.5" bind:value={t.percentage} on:input={recompute} /></td>
                            <td class="p-1 text-end fw-semibold align-middle small">{taxItemTotal(t).toFixed(2)}</td>
                            <td class="p-1 text-center"><button type="button" class="btn btn-sm text-danger" on:click={() => removeTax(i)}><i class="ti ti-x"></i></button></td>
                          </tr>
                        {/each}
                      </tbody>
                    </table>
                  {/if}
                  </div>
                </div>

                <!-- Discount + Total Label + Override + Grand Total -->
                <div class="col-12 border-top pt-3">
                  <div class="row g-2">
                    <div class="col-md-3">
                      <label class="form-label fw-semibold" style="font-size:12px;">Discount ({currencySymbol})</label>
                      <input type="number" min="0" step="0.01" class="form-control form-control-sm" bind:value={discount} on:input={recompute} />
                    </div>
                    <div class="col-md-3">
                      <label class="form-label fw-semibold" style="font-size:12px;">Total Label</label>
                      <input type="text" class="form-control form-control-sm" bind:value={totalAmountTitle} placeholder="Total Amount" />
                    </div>
                    <div class="col-md-3">
                      <label class="form-label fw-semibold" style="font-size:12px;">Total Override <span class="text-muted fw-normal">(0 = auto)</span></label>
                      <div class="input-group input-group-sm">
                        <span class="input-group-text">{currencySymbol}</span>
                        <input type="number" min="0" step="0.01" class="form-control" bind:value={totalAmountValue} />
                      </div>
                    </div>
                    <div class="col-md-3 d-flex align-items-end justify-content-end pb-1">
                      <div class="text-end">
                        <div class="text-muted" style="font-size:11px;">{totalAmountTitle || "Grand Total"}</div>
                        <div class="fw-bold text-success fs-5">{currencySymbol} {(effectiveTotal || 0).toLocaleString("en-IN")}</div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            {/if}

          {/if}
        {/if}
      </div>

      <!-- ── Footer ──────────────────────────────────────────────────────── -->
      <div class="flex items-center justify-between px-5 py-3 border-t border-gray-200 flex-shrink-0 gap-2 flex-shrink-0">
        {#if isView}
          <a href={detailUrl} class="btn btn-sm btn-primary"><i class="ti ti-external-link me-1"></i>Full Detail</a>
          <button type="button" class="btn btn-sm btn-outline-secondary" on:click={close}>Close</button>
        {:else}
          <div class="d-flex gap-2">
            <button type="button" class="btn btn-sm btn-outline-secondary" on:click={close}>Cancel</button>
            {#if step > 1}
              <button type="button" class="btn btn-sm btn-outline-secondary" on:click={prevStep}>
                <i class="ti ti-arrow-left me-1"></i>Back
              </button>
            {/if}
          </div>
          <div class="d-flex gap-2">
            {#if step < steps.length}
              <button type="button" class="btn btn-sm btn-primary" on:click={nextStep}>
                Next <i class="ti ti-arrow-right ms-1"></i>
              </button>
            {:else}
              <button type="button" class="btn btn-sm btn-success" disabled={loading} on:click={submit}>
                {#if loading}
                  <span class="spinner-border spinner-border-sm me-1"></span>Saving…
                {:else}
                  <i class="ti ti-check me-1"></i>Create {type}
                {/if}
              </button>
            {/if}
          </div>
        {/if}
      </div>

    </div>
  </div>
{/if}

