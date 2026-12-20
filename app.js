    (function () {
      const STORAGE_KEY = 'sr_study_tracker_v1';
      const DEFAULT_INTERVALS = [1, 3, 7, 14];

      // --- Local Date Helpers (avoids UTC timezone off-by-one bugs) ---
      function pad2(n) {
        return String(n).padStart(2, '0');
      }

      function getTodayYMD() {
        const d = new Date();
        return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
      }

      function parseYMD(ymd) {
        const [y, m, d] = ymd.split('-').map(Number);
        return new Date(y, m - 1, d);
      }

      function addDaysYMD(ymd, days) {
        const dt = parseYMD(ymd);
        dt.setDate(dt.getDate() + days);
        return `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())}`;
      }

      function diffDaysYMD(fromYMD, toYMD) {
        const a = parseYMD(fromYMD);
        const b = parseYMD(toYMD);
        return Math.round((b - a) / 86400000);
      }

      function formatShortDate(ymd) {
        const dt = parseYMD(ymd);
        return dt.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
      }

      function formatLongDate(ymd) {
        const dt = parseYMD(ymd);
        return dt.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
      }

      function generateId() {
        return 't_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
      }

      function escapeHtml(str) {
        return String(str)
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;')
          .replace(/'/g, '&#39;');
      }

      // --- State & Persistence ---
      let state = {
        intervals: [...DEFAULT_INTERVALS],
        topics: []
      };
      let activeTab = 'today';
      let confirmCallback = null;

      function loadState() {
        try {
          const raw = localStorage.getItem(STORAGE_KEY);
          if (!raw) return;
          const parsed = JSON.parse(raw);
          if (parsed && Array.isArray(parsed.topics)) {
            state.topics = parsed.topics;
            if (Array.isArray(parsed.intervals) && parsed.intervals.length > 0) {
              state.intervals = parsed.intervals.map(Number).filter(n => Number.isInteger(n) && n > 0);
            }
          }
        } catch (err) {
          // Storage unavailable in restricted contexts; fall back to in-memory state
        }
      }

      function saveState() {
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
        } catch (err) {
          showToast('Saved in memory (localStorage unavailable). Export JSON to back up.');
        }
      }

      // --- Toast ---
      function showToast(message) {
        const container = document.getElementById('toastContainer');
        const el = document.createElement('div');
        el.className = 'toast';
        el.textContent = message;
        container.appendChild(el);
        setTimeout(() => {
          el.style.opacity = '0';
          el.style.transition = 'opacity 0.2s ease';
          setTimeout(() => el.remove(), 220);
        }, 3000);
      }

      // --- Confirm Modal ---
      function openConfirm(title, message, okLabel, isDanger, onConfirm) {
        document.getElementById('confirmTitle').textContent = title;
        document.getElementById('confirmMessage').textContent = message;
        const okBtn = document.getElementById('confirmOkBtn');
        okBtn.textContent = okLabel || 'Confirm';
        okBtn.className = isDanger ? 'btn btn-danger' : 'btn btn-primary';
        confirmCallback = onConfirm;
        document.getElementById('confirmModal').classList.add('open');
      }

      function closeConfirm() {
        document.getElementById('confirmModal').classList.remove('open');
        confirmCallback = null;
      }

      // --- Core Domain Logic ---
      function createTopic(title, subject, dateRead, notes) {
        const reviews = state.intervals.map((offset) => ({
          offset,
          dueDate: addDaysYMD(dateRead, offset),
          done: false,
          completedOn: null
        }));
        return {
          id: generateId(),
          title: title.trim(),
          subject: subject.trim(),
          dateRead,
          notes: notes.trim(),
          reviews
        };
      }

      function toggleReview(topicId, offset) {
        const topic = state.topics.find((t) => t.id === topicId);
        if (!topic) return;
        const rev = topic.reviews.find((r) => r.offset === offset);
        if (!rev) return;
        rev.done = !rev.done;
        rev.completedOn = rev.done ? getTodayYMD() : null;
        saveState();
        renderAll();
      }

      function deleteTopic(topicId) {
        const topic = state.topics.find((t) => t.id === topicId);
        if (!topic) return;
        openConfirm(
          'Delete Topic',
          `Remove "${topic.title}" and all of its scheduled reviews?`,
          'Delete',
          true,
          () => {
            state.topics = state.topics.filter((t) => t.id !== topicId);
            saveState();
            renderAll();
            showToast('Topic deleted.');
          }
        );
      }

      function loadSampleTopics() {
        const today = getTodayYMD();
        const samples = [
          createTopic('Cardiology — Heart Failure Management', 'Internal Medicine', addDaysYMD(today, -1), 'Pages 112–134, diuretics & GDMT'),
          createTopic('Antibiotic Mechanisms & Spectrum', 'Pharmacology', addDaysYMD(today, -3), 'Beta-lactams, macrolides, fluoroquinolones'),
          createTopic('Upper Limb Brachial Plexus Lesions', 'Anatomy', addDaysYMD(today, -8), 'Erb-Duchenne vs. Klumpke palsy'),
          createTopic('Acute Kidney Injury Workup', 'Internal Medicine', today, 'Prerenal vs. intrinsic vs. postrenal')
        ];
        // Mark earlier passes on older sample topics as completed so the demo feels realistic
        samples[1].reviews[0].done = true;
        samples[1].reviews[0].completedOn = addDaysYMD(today, -2);
        samples[2].reviews[0].done = true;
        samples[2].reviews[0].completedOn = addDaysYMD(today, -7);
        samples[2].reviews[1].done = true;
        samples[2].reviews[1].completedOn = addDaysYMD(today, -5);

        state.topics = [...samples, ...state.topics];
        saveState();
        renderAll();
        showToast('Loaded 4 sample topics.');
      }

      // --- Rendering ---
      function updatePreview() {
        const dateVal = document.getElementById('dateInput').value || getTodayYMD();
        const previewEl = document.getElementById('schedulePreview');
        const chips = state.intervals
          .map((d) => `<span class="preview-chip"><strong>+${d}d</strong> ${escapeHtml(formatShortDate(addDaysYMD(dateVal, d)))}</span>`)
          .join('');
        previewEl.innerHTML = `<span>Scheduled review dates:</span> ${chips}`;
      }

      function renderStatsAndBadges() {
        const today = getTodayYMD();
        const in7Days = addDaysYMD(today, 7);

        let dueTodayOpen = 0;
        let dueTodayDone = 0;
        let overdueCount = 0;
        let upcoming7Count = 0;
        let totalPasses = 0;
        let donePasses = 0;

        for (const topic of state.topics) {
          for (const rev of topic.reviews) {
            totalPasses++;
            if (rev.done) {
              donePasses++;
              if (rev.dueDate === today || rev.completedOn === today) {
                dueTodayDone++;
              }
            } else {
              if (rev.dueDate === today) {
                dueTodayOpen++;
              } else if (rev.dueDate < today) {
                overdueCount++;
              } else if (rev.dueDate <= in7Days) {
                upcoming7Count++;
              }
            }
          }
        }

        const totalActionableToday = dueTodayOpen + overdueCount;
        const pct = totalPasses > 0 ? Math.round((donePasses / totalPasses) * 100) : 0;

        document.getElementById('statDueToday').textContent = String(dueTodayOpen);
        document.getElementById('statDueSub').textContent = `${dueTodayDone} completed today`;

        const overdueEl = document.getElementById('statOverdue');
        overdueEl.textContent = String(overdueCount);
        overdueEl.className = overdueCount > 0 ? 'stat-value is-warning' : 'stat-value';

        document.getElementById('statUpcoming').textContent = String(upcoming7Count);
        document.getElementById('statTopics').textContent = String(state.topics.length);
        document.getElementById('statCompletionRate').textContent = `${pct}% passes done`;

        document.getElementById('badgeToday').textContent = String(totalActionableToday);
        document.getElementById('badgeUpcoming').textContent = String(upcoming7Count);
        document.getElementById('badgeAll').textContent = String(state.topics.length);

        document.getElementById('intervalsBadge').textContent = state.intervals.map((n) => `+${n}`).join(', ') + 'd';
      }

      function renderReviewRow(item, isOverdue) {
        const { topic, review } = item;
        const today = getTodayYMD();
        const lateDays = isOverdue ? diffDaysYMD(review.dueDate, today) : 0;
        const checkSvg = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>`;

        return `
          <div class="review-item ${isOverdue && !review.done ? 'is-overdue' : ''} ${review.done ? 'is-done' : ''}">
            <button type="button" class="check-btn ${review.done ? 'checked' : ''}" data-action="toggle" data-topic-id="${escapeHtml(topic.id)}" data-offset="${review.offset}" aria-label="Mark ${escapeHtml(topic.title)} +${review.offset}d review as ${review.done ? 'incomplete' : 'complete'}">
              ${checkSvg}
            </button>
            <div class="item-body">
              <div class="item-top">
                <span class="item-title">${escapeHtml(topic.title)}</span>
                <span class="pass-pill ${isOverdue && !review.done ? 'overdue' : ''}">+${review.offset}d pass</span>
                ${topic.subject ? `<span class="tag">${escapeHtml(topic.subject)}</span>` : ''}
              </div>
              <div class="item-meta">
                <span>Read ${escapeHtml(formatShortDate(topic.dateRead))}</span>
                ${isOverdue && !review.done ? `<span style="color: var(--warning); font-weight: 600;">Due ${escapeHtml(formatShortDate(review.dueDate))} (${lateDays}d overdue)</span>` : ''}
                ${topic.notes ? `<span>${escapeHtml(topic.notes)}</span>` : ''}
              </div>
            </div>
          </div>
        `;
      }

      function renderTodayView() {
        const container = document.getElementById('viewToday');
        const today = getTodayYMD();

        const overdue = [];
        const dueToday = [];
        const completedToday = [];

        for (const topic of state.topics) {
          for (const review of topic.reviews) {
            if (review.done) {
              if (review.dueDate === today || review.completedOn === today) {
                completedToday.push({ topic, review });
              }
            } else if (review.dueDate < today) {
              overdue.push({ topic, review });
            } else if (review.dueDate === today) {
              dueToday.push({ topic, review });
            }
          }
        }

        overdue.sort((a, b) => a.review.dueDate.localeCompare(b.review.dueDate));
        dueToday.sort((a, b) => a.review.offset - b.review.offset);

        const totalForToday = overdue.length + dueToday.length + completedToday.length;

        if (state.topics.length === 0) {
          container.innerHTML = `
            <div class="empty-state">
              <h3>No study material logged yet</h3>
              <p>Add what you read today above to automatically generate your +1, +3, +7, and +14 day review schedule—or try sample topics first.</p>
              <div class="empty-actions">
                <button type="button" class="btn btn-primary" data-action="load-samples">Load Sample Topics</button>
              </div>
            </div>
          `;
          return;
        }

        if (totalForToday === 0) {
          container.innerHTML = `
            <div class="empty-state">
              <h3>All clear for today</h3>
              <p>You have no reviews due or overdue today. Check the Upcoming tab to preview your next sessions, or log new material above.</p>
            </div>
          `;
          return;
        }

        const progressPct = totalForToday > 0 ? Math.round((completedToday.length / totalForToday) * 100) : 0;
        let html = `
          <div class="progress-wrap">
            <div class="progress-meta">
              <span>Today's review progress</span>
              <strong>${completedToday.length} of ${totalForToday} completed (${progressPct}%)</strong>
            </div>
            <div class="progress-track">
              <div class="progress-fill" style="width: ${progressPct}%"></div>
            </div>
          </div>
        `;

        if (overdue.length > 0) {
          html += `<div class="section-label is-overdue"><span>Overdue (${overdue.length})</span></div>`;
          html += `<div class="review-list">${overdue.map((item) => renderReviewRow(item, true)).join('')}</div>`;
        }

        if (dueToday.length > 0) {
          html += `<div class="section-label"><span>Due Today (${dueToday.length})</span></div>`;
          html += `<div class="review-list">${dueToday.map((item) => renderReviewRow(item, false)).join('')}</div>`;
        }

        if (completedToday.length > 0) {
          html += `<div class="section-label"><span>Completed Today (${completedToday.length})</span></div>`;
          html += `<div class="review-list">${completedToday.map((item) => renderReviewRow(item, false)).join('')}</div>`;
        }

        container.innerHTML = html;
      }

      function renderUpcomingView() {
        const container = document.getElementById('viewUpcoming');
        const today = getTodayYMD();
        const grouped = new Map();

        for (const topic of state.topics) {
          for (const review of topic.reviews) {
            if (!review.done && review.dueDate > today) {
              if (!grouped.has(review.dueDate)) grouped.set(review.dueDate, []);
              grouped.get(review.dueDate).push({ topic, review });
            }
          }
        }

        const sortedDates = Array.from(grouped.keys()).sort();
        if (sortedDates.length === 0) {
          container.innerHTML = `
            <div class="empty-state">
              <h3>No upcoming reviews scheduled</h3>
              <p>Once you log study material, all future review dates will appear here grouped by day.</p>
            </div>
          `;
          return;
        }

        container.innerHTML = sortedDates
          .map((dateStr) => {
            const items = grouped.get(dateStr);
            const daysAway = diffDaysYMD(today, dateStr);
            const relative = daysAway === 1 ? 'Tomorrow' : `In ${daysAway} days`;
            const rowsHtml = items
              .map(({ topic, review }) => `
                <div class="day-row">
                  <div style="display:flex; flex-wrap:wrap; align-items:center; gap:8px;">
                    <span style="font-weight:600;">${escapeHtml(topic.title)}</span>
                    ${topic.subject ? `<span class="tag">${escapeHtml(topic.subject)}</span>` : ''}
                  </div>
                  <span class="pass-pill">+${review.offset}d</span>
                </div>
              `)
              .join('');

            return `
              <div class="day-group">
                <div class="day-group-header">
                  <span>${escapeHtml(formatLongDate(dateStr))}</span>
                  <span style="color: var(--text-muted); font-weight: 500;">${relative} · ${items.length} ${items.length === 1 ? 'review' : 'reviews'}</span>
                </div>
                <div class="day-group-list">${rowsHtml}</div>
              </div>
            `;
          })
          .join('');
      }

      function renderAllMaterialView() {
        const listEl = document.getElementById('allMaterialList');
        const filterEl = document.getElementById('subjectFilter');
        const datalistEl = document.getElementById('subjectSuggestions');
        const query = (document.getElementById('searchInput').value || '').trim().toLowerCase();
        const selectedSubject = filterEl.value;
        const today = getTodayYMD();

        // Update subject filter & datalist options
        const subjects = Array.from(new Set(state.topics.map((t) => t.subject).filter(Boolean))).sort();
        filterEl.innerHTML =
          `<option value="">All Subjects</option>` +
          subjects.map((s) => `<option value="${escapeHtml(s)}" ${s === selectedSubject ? 'selected' : ''}>${escapeHtml(s)}</option>`).join('');
        datalistEl.innerHTML = subjects.map((s) => `<option value="${escapeHtml(s)}"></option>`).join('');

        const filtered = state.topics.filter((t) => {
          if (selectedSubject && t.subject !== selectedSubject) return false;
          if (query) {
            const haystack = `${t.title} ${t.subject} ${t.notes}`.toLowerCase();
            if (!haystack.includes(query)) return false;
          }
          return true;
        });

        if (filtered.length === 0) {
          listEl.innerHTML = `
            <div class="empty-state">
              <h3>${state.topics.length === 0 ? 'No topics logged yet' : 'No matching topics'}</h3>
              <p>${state.topics.length === 0 ? 'Use the form above to log your first study session.' : 'Try clearing your search or subject filter.'}</p>
            </div>
          `;
          return;
        }

        listEl.innerHTML = filtered
          .map((topic) => {
            const passesHtml = topic.reviews
              .map((rev) => {
                let cls = '';
                let prefix = '';
                if (rev.done) {
                  cls = 'done';
                  prefix = '✓ ';
                } else if (rev.dueDate < today) {
                  cls = 'overdue';
                } else if (rev.dueDate === today) {
                  cls = 'today';
                }
                return `
                  <button type="button" class="pass-toggle ${cls}" data-action="toggle" data-topic-id="${escapeHtml(topic.id)}" data-offset="${rev.offset}" title="Click to toggle completion">
                    <span>${prefix}+${rev.offset}d</span>
                    <span style="opacity:0.8;">${escapeHtml(formatShortDate(rev.dueDate))}</span>
                  </button>
                `;
              })
              .join('');

            return `
              <div class="material-card">
                <div class="material-head">
                  <div>
                    <div class="item-top">
                      <span class="item-title">${escapeHtml(topic.title)}</span>
                      ${topic.subject ? `<span class="tag">${escapeHtml(topic.subject)}</span>` : ''}
                    </div>
                    <div class="item-meta">
                      <span>Read ${escapeHtml(formatLongDate(topic.dateRead))}</span>
                      ${topic.notes ? `<span>${escapeHtml(topic.notes)}</span>` : ''}
                    </div>
                  </div>
                  <button type="button" class="btn btn-ghost btn-sm" data-action="delete" data-topic-id="${escapeHtml(topic.id)}" aria-label="Delete ${escapeHtml(topic.title)}">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"></path><path d="M10 11v6"></path><path d="M14 11v6"></path></svg>
                  </button>
                </div>
                <div class="pass-row">${passesHtml}</div>
              </div>
            `;
          })
          .join('');
      }

      function switchTab(tabName) {
        activeTab = tabName;
        document.querySelectorAll('.tab-btn').forEach((btn) => {
          const isActive = btn.dataset.tab === tabName;
          btn.classList.toggle('active', isActive);
          btn.setAttribute('aria-selected', String(isActive));
        });
        document.getElementById('viewToday').style.display = tabName === 'today' ? 'block' : 'none';
        document.getElementById('viewUpcoming').style.display = tabName === 'upcoming' ? 'block' : 'none';
        document.getElementById('viewAll').style.display = tabName === 'all' ? 'block' : 'none';
      }

      function renderAll() {
        renderStatsAndBadges();
        renderTodayView();
        renderUpcomingView();
        renderAllMaterialView();
        updatePreview();
      }

      // --- JSON Export / Import ---
      function exportJSON() {
        const payload = {
          version: 1,
          exportedAt: new Date().toISOString(),
          intervals: state.intervals,
          topics: state.topics
        };
        const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `study-reviews-${getTodayYMD()}.json`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
        showToast(`Exported ${state.topics.length} topics to JSON.`);
      }

      function handleImportFile(file) {
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
          try {
            const data = JSON.parse(String(reader.result));
            if (!data || !Array.isArray(data.topics)) {
              showToast('Invalid JSON backup file.');
              return;
            }
            const validTopics = data.topics.filter(
              (t) => t && typeof t.title === 'string' && typeof t.dateRead === 'string' && Array.isArray(t.reviews)
            );
            openConfirm(
              'Import JSON Backup',
              `Replace your current ${state.topics.length} topic(s) with ${validTopics.length} topic(s) from "${file.name}"?`,
              'Import Backup',
              false,
              () => {
                state.topics = validTopics;
                if (Array.isArray(data.intervals) && data.intervals.length > 0) {
                  const cleaned = data.intervals.map(Number).filter((n) => Number.isInteger(n) && n > 0);
                  if (cleaned.length > 0) state.intervals = cleaned;
                }
                saveState();
                renderAll();
                showToast(`Imported ${validTopics.length} topics.`);
              }
            );
          } catch (err) {
            showToast('Could not parse JSON file.');
          }
        };
        reader.readAsText(file);
      }

      // --- Event Listeners ---
      function init() {
        loadState();
        const today = getTodayYMD();
        document.getElementById('todayLabel').textContent = formatLongDate(today);
        document.getElementById('dateInput').value = today;

        // Add form
        document.getElementById('dateInput').addEventListener('input', updatePreview);
        document.getElementById('addForm').addEventListener('submit', (e) => {
          e.preventDefault();
          const titleEl = document.getElementById('materialInput');
          const subjectEl = document.getElementById('subjectInput');
          const dateEl = document.getElementById('dateInput');
          const notesEl = document.getElementById('notesInput');

          const title = titleEl.value.trim();
          const dateVal = dateEl.value || getTodayYMD();
          if (!title) return;

          const topic = createTopic(title, subjectEl.value, dateVal, notesEl.value);
          state.topics.unshift(topic);
          saveState();

          titleEl.value = '';
          notesEl.value = '';
          titleEl.focus();

          renderAll();
          showToast(`Scheduled ${topic.reviews.length} reviews for "${topic.title}".`);
        });

        // Tabs
        document.querySelectorAll('.tab-btn').forEach((btn) => {
          btn.addEventListener('click', () => switchTab(btn.dataset.tab));
        });

        // Search & Filter
        document.getElementById('searchInput').addEventListener('input', renderAllMaterialView);
        document.getElementById('subjectFilter').addEventListener('change', renderAllMaterialView);

        // Delegated actions (check-off, delete, load samples)
        document.addEventListener('click', (e) => {
          const btn = e.target.closest('[data-action]');
          if (!btn) return;
          const action = btn.dataset.action;
          if (action === 'toggle') {
            toggleReview(btn.dataset.topicId, Number(btn.dataset.offset));
          } else if (action === 'delete') {
            deleteTopic(btn.dataset.topicId);
          } else if (action === 'load-samples') {
            loadSampleTopics();
          }
        });

        // Export / Import
        document.getElementById('exportBtn').addEventListener('click', exportJSON);
        const fileInput = document.getElementById('importFileInput');
        document.getElementById('importBtn').addEventListener('click', () => {
          fileInput.value = '';
          fileInput.click();
        });
        fileInput.addEventListener('change', (e) => handleImportFile(e.target.files[0]));

        // Settings modal
        const settingsModal = document.getElementById('settingsModal');
        document.getElementById('intervalsBtn').addEventListener('click', () => {
          document.getElementById('intervalsInput').value = state.intervals.join(', ');
          settingsModal.classList.add('open');
        });
        document.getElementById('closeSettingsBtn').addEventListener('click', () => {
          settingsModal.classList.remove('open');
        });
        document.getElementById('saveSettingsBtn').addEventListener('click', () => {
          const raw = document.getElementById('intervalsInput').value;
          const parsed = Array.from(
            new Set(
              raw
                .split(',')
                .map((s) => parseInt(s.trim(), 10))
                .filter((n) => Number.isInteger(n) && n > 0 && n <= 365)
            )
          ).sort((a, b) => a - b);

          if (parsed.length === 0) {
            showToast('Enter at least one valid positive number of days.');
            return;
          }
          state.intervals = parsed;
          saveState();
          settingsModal.classList.remove('open');
          renderAll();
          showToast(`Default intervals updated to +${parsed.join(', +')}d.`);
        });

        document.getElementById('clearAllTriggerBtn').addEventListener('click', () => {
          settingsModal.classList.remove('open');
          openConfirm(
            'Clear All Study Data',
            'This will permanently delete all logged topics and review history from this browser. Export a JSON backup first if you want to keep a copy.',
            'Clear Everything',
            true,
            () => {
              state.topics = [];
              saveState();
              renderAll();
              showToast('All study data cleared.');
            }
          );
        });

        // Confirm modal buttons
        document.getElementById('confirmCancelBtn').addEventListener('click', closeConfirm);
        document.getElementById('confirmOkBtn').addEventListener('click', () => {
          const cb = confirmCallback;
          closeConfirm();
          if (cb) cb();
        });

        // Close modals on backdrop click
        [settingsModal, document.getElementById('confirmModal')].forEach((backdrop) => {
          backdrop.addEventListener('click', (e) => {
            if (e.target === backdrop) backdrop.classList.remove('open');
          });
        });

        renderAll();
      }

      window.addEventListener('DOMContentLoaded', init);
    })();
