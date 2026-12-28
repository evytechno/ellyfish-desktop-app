<script>
  import DynamicDataTable from "$lib/components/DynamicDataTable.svelte";
  import { goto } from "$app/navigation";
  import { authApiFetch } from "$lib/api/client";
  import { API_ROUTES } from "$lib/constants/apiRoutes";
  import Swal from "sweetalert2";
  import { errorHandle } from "$lib/utils/errorHandle";
  import Loader from "$lib/components/Loader.svelte";
  import { onMount } from "svelte";
  import { checkAuth } from "$lib/utils/auth";
  import LoginScheduleEditor from "$lib/components/LoginScheduleEditor.svelte";
  import {
    canManageLoginSchedule,
    formatLoginDays,
    formatLoginException,
    istToday,
    loadLoginDays,
    loadLoginExceptions,
    serializeLoginDays,
    serializeLoginExceptions,
    validateLoginSchedule,
  } from "$lib/utils/loginSchedule";

  // Quick-edit modal for one user's schedule, or bulk login days for selected users
  let scheduleModal = null;
  let scheduleStart = "";
  let scheduleEnd = "";
  let scheduleDays = [];
  let scheduleExceptions = [];
  let scheduleError = "";
  let scheduleSaving = false;
  let slotAction = "add";
  let existingSlots = [];

  let selectedUserIds = new Set();
  let sendingWarning = false;
  let loadingData = true;

  let firstLoad = false;
  let currentUser;
  onMount(async () => {
    currentUser = checkAuth();
    if (currentUser?.role === "user") {
      loadingData = false;
      loading = false;
      Swal.fire({
        icon: "warning",
        title: "Access Denied",
        text: "You are not authorized to view this page.",
        confirmButtonText: "Go Back",
      }).then(() => {
        window.history.back();
      });
      return;
    }
    fetchUsers();
    setTimeout(() => {
      firstLoad = true;
    }, 500);
    document.addEventListener("change", (e) => {
      const cb = e.target.closest(".warn-check");
      if (cb) {
        const id = Number(cb.dataset.id);
        if (cb.checked) selectedUserIds.add(id);
        else selectedUserIds.delete(id);
        selectedUserIds = new Set(selectedUserIds); // trigger reactivity
      }
    });

    document.addEventListener("click", (e) => {
      const target = e.target.closest(".updateStatus");
      if (target) {
        const id = target.dataset.id;
        changeStatus(id);
      }
      const timeTarget = e.target.closest(".updateLoginTime");
      if (timeTarget) {
        const id = timeTarget.dataset.id;
        changeLoginTime(id);
      }
    });
  });

  let loading;

  let trashBin = false;

  let users = [];
  let currentPage = 1;
  let rowsPerPage = 10;
  let totalItems = 0;
  let searchTerm = "";
  $: columns = [
    {
      key: "id",
      label: "",
      render: (val, row) => {
        const checked = selectedUserIds.has(row.id) ? "checked" : "";
        return `<input type="checkbox" class="form-check-input warn-check" data-id="${row.id}" ${checked} style="width:18px;height:18px;cursor:pointer;" />`;
      },
    },
    {
      key: "name",
      label: "Name",
      render: (val, row) => {
        const badge =
          row.status === "banned"
            ? `<span class="badge bg-danger ms-1" style="font-size:10px;">Banned</span>`
            : row.status === "inactive"
            ? `<span class="badge bg-secondary ms-1" style="font-size:10px;">Inactive</span>`
            : "";
        return `<a href="/admin/user/${row.id}" class="flex items-center gap-1 text-danger capitalize">${row.name}</a>`;
      },
    },
    { key: "email", label: "Email" },
    {
      key: "company",
      label: "Company",
      render: (val, row) => {
        return row?.company ? row?.company?.name : "-";
      },
    },
    {
      key: "role",
      label: "Role",
      render: (val, row) => {
        const roles = row?.roles && row.roles.length > 0 ? row.roles : [row?.role];
        const badges = roles.map((r) => {
          const isPrimary = r === row?.role;
          const sub = (r === "user" && row?.subRole) ? ` <span style="font-size:10px;opacity:0.75">(${row.subRole})</span>` : "";
          return `<span class="badge ${isPrimary ? 'bg-primary' : 'bg-secondary'} me-1 text-capitalize">${r}${sub}</span>`;
        }).join("");
        return `<div class="d-flex flex-wrap gap-1">${badges}</div>`;
      },
    },
    {
      key: "status",
      label: "Status",
      render: (val, row) => {
        if (row.status.toLowerCase() === "active") {
          return `<div class="flex items-center gap-1 text-success capitalize cursor-pointer updateStatus" data-id="${row.id}"><i class="ti ti-circle-check me-1"></i>${row.status}</div>`;
        }
        if (row.status.toLowerCase() === "inactive") {
          return `<div class="flex items-center gap-1 text-secondary capitalize cursor-pointer updateStatus" data-id="${row.id}"><i class="ti ti-circle-minus me-1"></i>${row.status}</div>`;
        }
        if (row.status.toLowerCase() === "banned") {
          return `<div class="flex items-center gap-1 text-danger capitalize cursor-pointer updateStatus" data-id="${row.id}"><i class="ti ti-ban me-1"></i>${row.status}</div>`;
        }
      },
    },
    {
      key: "lastLogin",
      label: "Last Login",
      render: (val, row) => {
        if (row.lastLogin) {
          const d = new Date(row.lastLogin);
          return `${String(d.getDate()).padStart(2, "0")}-${String(d.getMonth() + 1).padStart(2, "0")}-${d.getFullYear()} ${String(d.getHours() % 12 || 12).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")} ${d.getHours() >= 12 ? "PM" : "AM"}`;
        } else {
          return `-`;
        }
      },
    },
    {
      key: "loginStartTime",
      label: "Login Window",
      render: (val, row) => {
        const start = row.loginStartTime || "09:00";
        const end   = row.loginEndTime   || "18:10";
        const isCustom = row.loginStartTime || row.loginEndTime;
        const badge = isCustom
          ? `<span class="badge bg-success ms-1" style="font-size:10px;">Custom</span>`
          : `<span class="badge bg-secondary ms-1" style="font-size:10px;">Default</span>`;
        const extras = loadLoginExceptions(row.loginExceptions).length;
        const extraBadge = extras
          ? `<span class="badge bg-info ms-1" style="font-size:10px;">+${extras} extra</span>`
          : "";
        return `<div class="cursor-pointer updateLoginTime" data-id="${row.id}">
          <div class="flex items-center gap-1">
            <i class="ti ti-clock text-primary fs-14"></i>
            <span class="text-primary">${start} – ${end}</span>${badge}
          </div>
          <div class="text-muted" style="font-size:11px;">${formatLoginDays(row.loginDays)}${extraBadge}</div>
        </div>`;
      },
    },
  ];

  let actions = [
    {
      label: "Edit",
      icon: "ti ti-edit",
      onClick: (id) => editRecord(id),
      color: "btn-soft-info",
    },
    {
      label: "Delete",
      icon: "ti ti-trash",
      onClick: (id) => deleteRecord(id),
      color: "btn-soft-danger",
    },
  ];

  let refresh = false;
  let debounceRefreshTimeout;
  async function refreshPage() {
    if (debounceRefreshTimeout) clearTimeout(debounceRefreshTimeout);
    debounceRefreshTimeout = setTimeout(async () => {
      refresh = true;
      try {
        await Promise.all([fetchUsers()]);
      } catch (error) {
      } finally {
        refresh = false;
      }
    }, 200);
  }

  async function fetchUsers() {
    loadingData = true;
    try {
      const query = new URLSearchParams({
        page: currentPage.toString(),
        limit: rowsPerPage.toString(),
        search: searchTerm || "",
      });
      if (trashBin) {
        query.append("withDeleted", trashBin);
      }

      const data = await authApiFetch(
        `${API_ROUTES.USER}?${query.toString()}`,
        { method: "GET" }
      );

      users = data.data;
      totalItems = data.total;
    } catch (error) {
      loading = false;
      const validationErrors = errorHandle(error);
    } finally {
      loading = false;
      setTimeout(() => {
        loadingData = false;
      }, 500);
    }
  }

  const editRecord = async (id) => {
    goto("/admin/user/edit/" + id);
  };

  async function deleteRecord(id) {
    Swal.fire({
      title: "Delete Confirmation",
      text: "Are you sure you want to delete this record?",
      icon: "warning",
      showCancelButton: true,
      confirmButtonText: "Yes, delete it!",
    }).then(async (result) => {
      if (result.isConfirmed) {
        try {
          const data = await authApiFetch(`${API_ROUTES.USER}/${id}`, {
            method: "DELETE",
          });
          users = users.filter((user) => user.id !== id); // Remove from local list
          Swal.fire("Deleted!", data.message, "success");
          goto("/admin/user");
        } catch (err) {
          const validationErrors = errorHandle(err);
        }
      }
    });
  }

  async function changeStatus(id) {
    const user = users.find((u) => u.id === Number(id));
    if (!user) return;

    const { value: selectedStatus, isConfirmed } = await Swal.fire({
      title: "Change User Status",
      text: `Select a new status for ${user?.name}.`,
      icon: "question",
      input: "select",
      inputOptions: {
        active: "Active",
        inactive: "Inactive",
        banned: "Banned",
      },
      inputPlaceholder: "Choose status",
      inputValue: user.status,
      showCancelButton: true,
      confirmButtonText: "Update Status",
      cancelButtonText: "Cancel",
      confirmButtonColor: "#28a745",
      customClass: {
        input: "form-select !w-auto",
      },
      inputValidator: (value) => {
        if (!value) return "Please select a status!";
      },
    });

    if (!isConfirmed) return;

    try {
      Swal.showLoading();

      await authApiFetch(`${API_ROUTES.USER}/${id}`, {
        method: "PUT",
        data: JSON.stringify({ status: selectedStatus }),
      });

      users = users.map((u) =>
        u.id === Number(id) ? { ...u, status: selectedStatus } : u
      );

      // Swal.fire(
      //   "Success!",
      //   `User status changed to "${selectedStatus}".`,
      //   "success"
      // );
    } catch (err) {
    }
  }

  function changeLoginTime(id) {
    const user = users.find((u) => u.id === Number(id));
    if (!user) return;
    if (!canManageLoginSchedule(currentUser, user.id)) {
      Swal.fire("Not allowed", "You cannot change your own login schedule.", "warning");
      return;
    }
    scheduleStart = user.loginStartTime || "09:00";
    scheduleEnd = user.loginEndTime || "18:10";
    scheduleDays = loadLoginDays(user.loginDays);
    scheduleExceptions = loadLoginExceptions(user.loginExceptions);
    scheduleError = "";
    scheduleModal = { user };
  }

  function openBulkLoginDays() {
    const ids = [...selectedUserIds].filter((id) => canManageLoginSchedule(currentUser, id));
    if (!ids.length) {
      Swal.fire("Not allowed", "Select users whose login days you can change.", "warning");
      return;
    }
    scheduleDays = loadLoginDays(null);
    scheduleExceptions = [];
    scheduleError = "";
    scheduleModal = { ids };
  }

  function openBulkLoginSlots() {
    const ids = [...selectedUserIds].filter((id) => canManageLoginSchedule(currentUser, id));
    if (!ids.length) {
      Swal.fire("Not allowed", "Select users whose login slots you can change.", "warning");
      return;
    }
    const seen = new Map();
    for (const user of users) {
      if (!ids.includes(user.id)) continue;
      for (const slot of loadLoginExceptions(user.loginExceptions)) {
        seen.set(formatLoginException(slot), slot);
      }
    }
    existingSlots = [...seen.values()].sort((a, b) =>
      `${a.date}${a.startTime}`.localeCompare(`${b.date}${b.startTime}`),
    );
    scheduleDays = loadLoginDays(null);
    scheduleError = "";
    setSlotAction("add");
    scheduleModal = { ids, slots: true };
  }

  function setSlotAction(action) {
    slotAction = action;
    scheduleError = "";
    scheduleExceptions = action === "add" ? [{ date: istToday(), startTime: "", endTime: "" }] : [];
  }

  function pickExistingSlot(slot) {
    const label = formatLoginException(slot);
    if (scheduleExceptions.some((s) => s.date && formatLoginException(s) === label)) return;
    scheduleExceptions = [...scheduleExceptions, { ...slot }];
  }

  async function saveSchedule() {
    scheduleError = validateLoginSchedule(scheduleDays, scheduleExceptions);
    if (!scheduleError && scheduleModal.slots && !scheduleExceptions.length) {
      scheduleError = "Add at least one login slot.";
    }
    if (scheduleError) return;
    scheduleSaving = true;
    try {
      if (scheduleModal.slots) {
        const result = await authApiFetch(`${API_ROUTES.USER}/login-slots`, {
          method: "POST",
          data: {
            userIds: scheduleModal.ids,
            slots: serializeLoginExceptions(scheduleExceptions),
            action: slotAction,
          },
        });
        const updated = new Map(result.data.map((u) => [u.id, u.loginExceptions]));
        users = users.map((u) => (updated.has(u.id) ? { ...u, loginExceptions: updated.get(u.id) } : u));
        scheduleModal = null;
        selectedUserIds = new Set();
        Swal.fire(result.updated ? "Saved!" : "No changes", result.message, result.updated ? "success" : "info");
      } else if (scheduleModal.user) {
        const { user } = scheduleModal;
        const values = {
          loginStartTime: scheduleStart && scheduleStart !== "09:00" ? scheduleStart : null,
          loginEndTime: scheduleEnd && scheduleEnd !== "18:10" ? scheduleEnd : null,
          loginDays: serializeLoginDays(scheduleDays),
          loginExceptions: serializeLoginExceptions(scheduleExceptions),
        };
        await authApiFetch(`${API_ROUTES.USER}/${user.id}`, { method: "PUT", data: values });
        users = users.map((u) => (u.id === user.id ? { ...u, ...values } : u));
        scheduleModal = null;
        Swal.fire("Saved!", "Login window updated successfully.", "success");
      } else {
        const loginDays = serializeLoginDays(scheduleDays);
        const saved = new Set();
        try {
          for (const id of scheduleModal.ids) {
            await authApiFetch(`${API_ROUTES.USER}/${id}`, { method: "PUT", data: { loginDays } });
            saved.add(id);
          }
        } finally {
          users = users.map((u) => (saved.has(u.id) ? { ...u, loginDays } : u));
        }
        scheduleModal = null;
        selectedUserIds = new Set();
        Swal.fire("Saved!", `Login days updated for ${saved.size} user(s).`, "success");
      }
    } catch (err) {
      errorHandle(err);
    } finally {
      scheduleSaving = false;
    }
  }

  $: [searchTerm, currentPage, rowsPerPage, trashBin], checkFetchRecord();

  function checkFetchRecord() {
    if (firstLoad) {
      fetchUsers();
    }
  }

  async function sendWarning() {
    if (selectedUserIds.size === 0) {
      Swal.fire({ icon: "warning", title: "No users selected", text: "Please select at least one user to send a warning." });
      return;
    }

    const { value: formValues, isConfirmed } = await Swal.fire({
      title: `<span style="font-size:1.1rem;font-weight:700;">⚠️ Send Warning</span>`,
      html: `
        <div style="text-align:left;">
          <div style="margin-bottom:14px;">
            <label style="font-weight:600;font-size:0.85rem;color:#374151;display:block;margin-bottom:5px;">
              📝 Message
            </label>
            <textarea id="swal-warn-msg" rows="3"
              style="width:100%;padding:8px 10px;border:1.5px solid #e5e7eb;border-radius:8px;font-size:0.92rem;resize:vertical;outline:none;"
            >Reminder: Mobile usage during work hours is not permitted. Please focus on your tasks.</textarea>
          </div>

          <div style="margin-bottom:14px;">
            <label style="font-weight:600;font-size:0.85rem;color:#374151;display:block;margin-bottom:5px;">
              ⏱️ Auto-close Duration
            </label>
            <select id="swal-warn-duration"
              style="width:100%;padding:8px 10px;border:1.5px solid #e5e7eb;border-radius:8px;font-size:0.92rem;outline:none;">
              <option value="10">10 seconds</option>
              <option value="20">20 seconds</option>
              <option value="30">30 seconds</option>
              <option value="60">60 seconds</option>
            </select>
          </div>

          <div style="display:flex;align-items:center;gap:10px;padding:10px 12px;background:#f9fafb;border-radius:8px;border:1.5px solid #e5e7eb;">
            <input type="checkbox" id="swal-warn-sound" checked
              style="width:18px;height:18px;cursor:pointer;accent-color:#ef4444;" />
            <label for="swal-warn-sound" style="font-weight:600;font-size:0.88rem;color:#374151;cursor:pointer;margin:0;">
              🔔 Play alert sound on user screen
            </label>
          </div>

          <div style="margin-top:12px;padding:8px 12px;background:#fef2f2;border-radius:8px;border-left:3px solid #ef4444;">
            <p style="margin:0;font-size:0.8rem;color:#991b1b;">
              Sending to <strong>${selectedUserIds.size}</strong> selected user(s)
            </p>
          </div>
        </div>
      `,
      showCancelButton: true,
      confirmButtonText: "🚀 Send Warning",
      cancelButtonText: "Cancel",
      confirmButtonColor: "#ef4444",
      width: 480,
      focusConfirm: false,
      preConfirm: () => {
        const msg = document.getElementById("swal-warn-msg").value.trim();
        if (!msg) { Swal.showValidationMessage("Message cannot be empty."); return false; }
        return {
          message:  msg,
          duration: Number(document.getElementById("swal-warn-duration").value),
          sound:    document.getElementById("swal-warn-sound").checked,
        };
      },
    });

    if (!isConfirmed || !formValues) return;

    sendingWarning = true;
    try {
      await authApiFetch(`${API_ROUTES.WARNING}/send`, {
        method: "POST",
        data: JSON.stringify({
          userIds:  [...selectedUserIds],
          message:  formValues.message,
          duration: formValues.duration,
          sound:    formValues.sound,
        }),
      });
      selectedUserIds = new Set();
      Swal.fire({ icon: "success", title: "Warning Sent!", timer: 1500, showConfirmButton: false });
    } catch (err) {
      Swal.fire({ icon: "error", title: "Failed", text: errorHandle(err) });
    } finally {
      sendingWarning = false;
    }
  }
</script>

{#if loadingData}
  <Loader />
{/if}
<div class="page-wrapper">
  <!-- Start Content -->
  <div class="content pb-0">
    <!-- Page Header -->
    <div class="flex items-center justify-between gap-2 mb-4 flex-wrap">
      <div>
        <h4 class="mb-1">Users</h4>
        <nav aria-label="breadcrumb">
          <ol class="breadcrumb mb-0 p-0">
            <li class="breadcrumb-item"><a href="/admin/dashboard">Home</a></li>
            <li class="breadcrumb-item active" aria-current="page">Users</li>
          </ol>
        </nav>
      </div>
      <div class="gap-2 d-flex align-items-center flex-wrap">
        <a
          href="#refresh"
          on:click={refreshPage}
          class="btn btn-icon btn-outline-light shadow"
          data-bs-toggle="tooltip"
          data-bs-placement="top"
          aria-label="Refresh"
          data-bs-original-title="Refresh"><i class="ti ti-refresh"></i></a
        >
        <a
          href="#collapse-header"
          class="btn btn-icon btn-outline-light shadow"
          data-bs-toggle="tooltip"
          data-bs-placement="top"
          aria-label="Collapse"
          data-bs-original-title="Collapse"
          id="collapse-header"><i class="ti ti-transition-top"></i></a
        >
      </div>
    </div>
    <!-- End Page Header -->

    <!-- card start -->
    <div class="card border-0 rounded-0">
      <div
        class="card-header flex items-center justify-between gap-2 flex-wrap"
      >
        {#if trashBin}
          <div class="pb-2.5">
            <button on:click={() => (trashBin = false)}>
              <i class="ti ti-arrow-narrow-left me-1"></i>Back
            </button>
          </div>
        {:else}
          <div class="input-icon input-icon-start position-relative">
            <h5>Users List</h5>
          </div>

          <div class="flex items-center gap-2 flex-wrap">
            {#if currentUser?.role != "user"}
              <div
                class="d-flex align-items-center shadow p-1 rounded border view-icons bg-white"
              >
                <button
                  on:click={() => (trashBin = true)}
                  class="flex-shrink-0 btn btn-sm p-1 border-0 fs-14 bg-primary text-white"
                >
                  <i class="ti ti-trash"></i>
                </button>
              </div>
            {/if}
            {#if selectedUserIds.size > 0 && canManageLoginSchedule(currentUser)}
              <button class="btn btn-outline-primary" on:click={openBulkLoginDays}>
                <i class="ti ti-calendar-week me-1"></i>
                Set Login Days ({selectedUserIds.size})
              </button>
              <button class="btn btn-outline-primary" on:click={openBulkLoginSlots}>
                <i class="ti ti-calendar-plus me-1"></i>
                Add Login Slot ({selectedUserIds.size})
              </button>
            {/if}
            {#if currentUser?.role === "master" || currentUser?.role === "admin"}
              <button
                class="btn btn-danger"
                on:click={sendWarning}
                disabled={sendingWarning || selectedUserIds.size === 0}
              >
                {#if sendingWarning}
                  <span class="spinner-border spinner-border-sm me-1"></span>
                {:else}
                  <i class="ti ti-alert-triangle me-1"></i>
                {/if}
                Send Warning{selectedUserIds.size > 0 ? ` (${selectedUserIds.size})` : ""}
              </button>
            {/if}
            <a href="/admin/user/add" class="btn btn-primary">
              <i class="ti ti-square-rounded-plus-filled me-1"></i>Add User
            </a>
          </div>
        {/if}
      </div>
      <div class="card-body">
        <DynamicDataTable
          loading={loadingData}
          {columns}
          {actions}
          data={[...users]}
          {currentPage}
          {rowsPerPage}
          {totalItems}
          totalPages={Math.ceil(totalItems / rowsPerPage)}
          serverMode={true}
          on:pageChange={(e) => (currentPage = e.detail)}
          on:rowsPerPageChange={(e) => {
            rowsPerPage = e.detail;
            currentPage = 1;
          }}
          on:search={(e) => {
            searchTerm = e.detail;
            currentPage = 1;
          }}
        />
      </div>
    </div>
    <!-- card end -->
  </div>
  <!-- End Content -->
</div>

{#if scheduleModal}
  <div class="schedule-backdrop">
    <div class="schedule-dialog" role="dialog" aria-modal="true" aria-label="Login schedule">
      <h5 class="mb-3">
        {#if scheduleModal.user}
          Login Window — {scheduleModal.user.name}
        {:else if scheduleModal.slots}
          Login Slots — {scheduleModal.ids.length} user(s)
        {:else}
          Set Login Days — {scheduleModal.ids.length} user(s)
        {/if}
      </h5>
      {#if scheduleModal.user}
        <div class="grid grid-cols-2 gap-3 mb-3">
          <div>
            <label class="form-label" for="schedule-start">Login Start Time</label>
            <input id="schedule-start" type="time" class="form-control" bind:value={scheduleStart} />
          </div>
          <div>
            <label class="form-label" for="schedule-end">Login End Time</label>
            <input id="schedule-end" type="time" class="form-control" bind:value={scheduleEnd} />
          </div>
        </div>
      {/if}
      {#if scheduleModal.slots}
        <div class="btn-group mb-3" role="group" aria-label="Slot action">
          <button type="button" class="btn btn-sm {slotAction === 'add' ? 'btn-primary' : 'btn-outline-primary'}" on:click={() => setSlotAction("add")}>Add</button>
          <button type="button" class="btn btn-sm {slotAction === 'remove' ? 'btn-primary' : 'btn-outline-primary'}" on:click={() => setSlotAction("remove")}>Remove</button>
        </div>
        {#if slotAction === "remove" && existingSlots.length}
          <div class="d-flex flex-wrap gap-2 mb-3">
            {#each existingSlots as slot}
              <button type="button" class="btn btn-sm btn-light border" on:click={() => pickExistingSlot(slot)}>
                {formatLoginException(slot)}
              </button>
            {/each}
          </div>
        {/if}
        <LoginScheduleEditor
          bind:exceptions={scheduleExceptions}
          showDays={false}
          hint={slotAction === "add"
            ? "These slots will be added to every selected user. Their existing slots stay."
            : "Matching slots will be removed from every selected user."}
          error={scheduleError}
        />
      {:else}
        <LoginScheduleEditor
          bind:days={scheduleDays}
          bind:exceptions={scheduleExceptions}
          showExceptions={!!scheduleModal.user}
          error={scheduleError}
        />
      {/if}
      <div class="d-flex justify-content-end gap-2 mt-4">
        <button type="button" class="btn btn-light" disabled={scheduleSaving} on:click={() => (scheduleModal = null)}>Cancel</button>
        <button type="button" class="btn btn-success" disabled={scheduleSaving} on:click={saveSchedule}>
          {scheduleSaving ? "Saving..." : scheduleModal.slots && slotAction === "remove" ? "Remove" : "Save"}
        </button>
      </div>
    </div>
  </div>
{/if}

<style>
  .schedule-backdrop {
    position: fixed;
    inset: 0;
    z-index: 1050;
    background: rgba(0, 0, 0, 0.45);
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 16px;
  }
  .schedule-dialog {
    background: #fff;
    border-radius: 8px;
    padding: 20px;
    width: 100%;
    max-width: 620px;
    max-height: 90vh;
    overflow-y: auto;
  }
</style>
