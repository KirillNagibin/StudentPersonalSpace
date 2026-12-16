import { db, doc, updateDoc, arrayRemove } from '../../firebase-config.js?v=20261216a';
import { state } from '../../state.js?v=20261216a';
import { escapeHtml } from '../../ui.js?v=20261216a';
import { formatLinksHtml, bindTwoStepConfirm, renderLiveLinkChips } from '../../utils.js?v=20261216a';
import { studentAdmin } from './store.js?v=20261216a';

export function refreshArchiveLinkChips() {
    const onPreview = (urls, idx, labelPrefix) => studentAdmin.hooks.openPreview(urls, idx, labelPrefix);
    renderLiveLinkChips(
        document.getElementById('arch-t-url-chips'),
        document.getElementById('arch-t-url-input')?.value || '',
        { labelPrefix: 'Материал', onPreview }
    );
    renderLiveLinkChips(
        document.getElementById('arch-h-hwurl-chips'),
        document.getElementById('arch-h-hwurl-input')?.value || '',
        { labelPrefix: 'Задание', onPreview }
    );
    renderLiveLinkChips(
        document.getElementById('arch-h-solurl-chips'),
        document.getElementById('arch-h-solurl-input')?.value || '',
        { labelPrefix: 'Решение', onPreview }
    );
}

export function collectActiveUrls(personalContainer, urlCls, courseLinks) {
    const seen = new Set();
    const addUrlStr = (raw) => {
        if (!raw || typeof raw !== 'string') return;
        raw.split(/\s+/).filter(Boolean).forEach(u => seen.add(u));
    };
    if (personalContainer) {
        personalContainer.querySelectorAll('.' + urlCls).forEach(input => addUrlStr(input.value));
    }
    if (Array.isArray(courseLinks)) {
        courseLinks.forEach(l => addUrlStr(typeof l === 'string' ? l : l?.url));
    }
    return Array.from(seen);
}

export function resetTopicForm() {
    studentAdmin.archiveEdit.topic = -1;
    document.getElementById('btn-add-arch-topic').innerText = 'Добавить';
    document.getElementById('btn-cancel-arch-topic').style.display = 'none';
    document.getElementById('arch-t-title-input').value = '';
    document.getElementById('arch-t-url-input').value = '';
    document.getElementById('arch-t-notes-input').value = '';
    refreshArchiveLinkChips();
}

export function resetHwForm() {
    studentAdmin.archiveEdit.hw = -1;
    studentAdmin.archiveEdit.pendingHw = null;
    document.getElementById('btn-add-arch-hw').innerText = 'Добавить';
    document.getElementById('btn-cancel-arch-hw').style.display = 'none';
    document.getElementById('arch-h-title-input').value = '';
    document.getElementById('arch-h-hwurl-input').value = '';
    document.getElementById('arch-h-solurl-input').value = '';
    document.getElementById('arch-h-feedback-input').value = '';
    refreshArchiveLinkChips();
}

export function updatePendingTabBadges(hwArray) {
    const list = hwArray || [];
    let physCount = 0;
    let mathCount = 0;
    list.forEach(hw => {
        if (hw.subject === 'math') mathCount++;
        else physCount++;
    });
    const physBadge = document.getElementById('admin-tab-badge-physics');
    const mathBadge = document.getElementById('admin-tab-badge-math');
    if (physBadge) {
        physBadge.textContent = physCount > 0 ? String(physCount) : '';
        physBadge.classList.toggle('visible', physCount > 0);
    }
    if (mathBadge) {
        mathBadge.textContent = mathCount > 0 ? String(mathCount) : '';
        mathBadge.classList.toggle('visible', mathCount > 0);
    }
}

export function renderPendingHW(hwArray) {
    updatePendingTabBadges(hwArray);
    const list = document.getElementById('admin-pending-hw-list');
    const persHwContainer = document.getElementById('admin-personal-hw-container');
    list.innerHTML = '';
    const allItems = hwArray || [];

    const currentSubj = state.adminCurrentSubject;
    const otherSubj = currentSubj === 'physics' ? 'math' : 'physics';
    const visibleItems = allItems.filter(hw => !hw.subject || hw.subject === currentSubj);
    const otherCount = allItems.filter(hw => hw.subject === otherSubj).length;

    const pendingCard = document.getElementById('cockpit-pending-card');
    const pendingCountBadge = document.getElementById('cockpit-pending-count');
    if (pendingCard) pendingCard.classList.toggle('has-pending', visibleItems.length > 0);
    if (pendingCountBadge) {
        pendingCountBadge.textContent = visibleItems.length > 0 ? String(visibleItems.length) : '';
        pendingCountBadge.classList.toggle('visible', visibleItems.length > 0);
    }

    if (visibleItems.length === 0) {
        const emptyMsg = document.createElement('div');
        emptyMsg.style.cssText = 'color: var(--text-muted); font-size: 0.9rem;';
        emptyMsg.textContent = `Нет новых работ по предмету «${currentSubj === 'physics' ? 'Физика' : 'Математика'}».`;
        list.appendChild(emptyMsg);
    } else {
        visibleItems.slice().reverse().forEach((hw) => {
            const item = document.createElement('div');
            item.style.cssText = 'display: flex; justify-content: space-between; align-items: center; padding: 12px; background: rgba(0,0,0,0.2); border: 1px solid var(--border); border-radius: 8px; gap: 12px;';
            const d = new Date(hw.timestamp).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
            const urlsHtml = (hw.file_urls || []).map((u, j) => `<a href="${escapeHtml(u)}" class="pdf-link" target="_blank" rel="noopener noreferrer" style="font-size: 0.8rem; margin-right: 12px;">Файл ${j + 1}</a>`).join('');
            const subjTag = hw.subject === 'math'
                ? '<span class="tag green" style="padding: 2px 8px; font-size: 0.72rem; margin-left: 8px;">Математика</span>'
                : (hw.subject === 'physics'
                    ? '<span class="tag blue" style="padding: 2px 8px; font-size: 0.72rem; margin-left: 8px;">Физика</span>'
                    : '<span class="tag gray" style="padding: 2px 8px; font-size: 0.72rem; margin-left: 8px;">Без предмета</span>');

            item.innerHTML = `
                <div style="flex:1;">
                    <div style="font-weight: 500;">Тема: <span style="color: var(--accent-light);">${escapeHtml(hw.topic)}</span>${subjTag}</div>
                    <div style="font-size: 0.8rem; color: var(--text-muted); margin-top: 4px;">Отправлено: ${escapeHtml(d)}</div>
                    <div style="margin-top: 8px;">${urlsHtml}</div>
                </div>
                <div style="display: flex; gap: 8px;">
                    <button class="btn-primary btn-eval-pending" data-id="${escapeHtml(hw.id)}" style="padding: 6px 12px; font-size: 0.85rem;">Оценить</button>
                    <button class="btn-danger btn-delete-pending" data-id="${escapeHtml(hw.id)}" style="padding: 6px 12px; font-size: 0.85rem;">Удалить</button>
                </div>
            `;
            list.appendChild(item);
        });
    }

    if (otherCount > 0) {
        const otherLabel = otherSubj === 'math' ? 'Математике' : 'Физике';
        const notice = document.createElement('div');
        notice.style.cssText = 'margin-top: 8px; padding: 10px 14px; border-radius: 8px; background: rgba(255,255,255,0.03); border: 1px dashed var(--border); display: flex; justify-content: space-between; align-items: center; font-size: 0.85rem; color: var(--text-muted);';
        notice.innerHTML = `<span>Есть ещё непроверенные работы по ${otherLabel}: <strong style="color: var(--text-main);">${otherCount}</strong></span><button type="button" class="btn-secondary switch-other-subj-btn" style="padding: 4px 10px; font-size: 0.8rem;">Перейти</button>`;
        notice.querySelector('.switch-other-subj-btn').onclick = () => {
            const targetTab = document.querySelector(`.admin-subject-tab[data-subject="${otherSubj}"]`);
            if (targetTab) targetTab.click();
        };
        list.appendChild(notice);
    }

    list.querySelectorAll('.btn-delete-pending').forEach(btn => {
        btn.onclick = async (e) => {
            const id = e.target.dataset.id;
            const hwObj = studentAdmin.archive.pending_hw.find(h => h.id === id);
            if (hwObj && state.selectedStudentUid) {
                e.target.disabled = true;
                e.target.textContent = 'Удаление...';
                try {
                    await updateDoc(doc(db, 'students_progress', state.selectedStudentUid), { pending_hw: arrayRemove(hwObj) });
                    studentAdmin.archive.pending_hw = studentAdmin.archive.pending_hw.filter(h => h.id !== id);
                    if (studentAdmin.archiveEdit.pendingHw === id) studentAdmin.archiveEdit.pendingHw = null;
                    renderPendingHW(studentAdmin.archive.pending_hw);
                    studentAdmin.hooks.fetchStudentsForAdmin();
                } catch (err) {
                    console.error(err);
                    e.target.disabled = false;
                    e.target.textContent = 'Удалить';
                }
            }
        };
    });

    list.querySelectorAll('.btn-eval-pending').forEach(btn => {
        btn.onclick = (e) => {
            e.preventDefault();
            const id = e.target.dataset.id;
            const item = studentAdmin.archive.pending_hw.find(h => h.id === id);
            if (!item) return;

            const wasEditingHw = studentAdmin.archiveEdit.hw > -1;
            studentAdmin.archiveEdit.hw = -1;
            studentAdmin.archiveEdit.pendingHw = item.id;
            document.getElementById('btn-add-arch-hw').innerText = 'Добавить';
            document.getElementById('btn-cancel-arch-hw').style.display = 'none';
            if (wasEditingHw) renderAdminArchiveLists();

            document.getElementById('arch-h-title-input').value = `ДЗ: ${item.topic}`;
            document.getElementById('arch-h-hwurl-input').value = collectActiveUrls(persHwContainer, 'pers-hw-url', studentAdmin.selectedCourseData?.hw_links).join(' ');
            document.getElementById('arch-h-solurl-input').value = (item.file_urls || []).join('\n');
            document.getElementById('arch-h-feedback-input').value = '';
            refreshArchiveLinkChips();

            studentAdmin.hooks.openStudentPanel('hw');
            if (Array.isArray(item.file_urls) && item.file_urls.length > 0) {
                studentAdmin.hooks.openPreview(item.file_urls, 0, 'Решение');
            }
            document.getElementById('arch-h-feedback-input').focus();
            state.hasUnsavedAdminChanges = true;
        };
    });
}

export function renderAdminArchiveLists() {
    const detailsT = document.getElementById('details-arch-topics');
    const summaryT = document.getElementById('summary-arch-topics');
    const tList = document.getElementById('admin-arch-topics-list');
    const topicsCount = studentAdmin.archive.topics.length;
    detailsT.style.display = topicsCount > 0 ? 'block' : 'none';
    if (summaryT) summaryT.textContent = `Сохранённые темы (${topicsCount})`;
    tList.innerHTML = '';

    if (topicsCount > 0) {
        const reversedTopics = studentAdmin.archive.topics.map((item, index) => ({ item, index })).reverse();
        const table = document.createElement('table');
        table.className = 'admin-archive-table';
        const rowsHtml = reversedTopics.map(({ item: t, index: originalIndex }) => {
            const isEditing = originalIndex === studentAdmin.archiveEdit.topic;
            const matHtml = formatLinksHtml(t.material_url, 'Материал');
            const notesHtml = t.notes && t.notes.trim()
                ? escapeHtml(t.notes)
                : '<span style="color: var(--text-muted);">—</span>';
            return `
                <tr class="${isEditing ? 'editing-row' : ''}">
                    <td style="font-weight: 500; color: var(--text-main);">${escapeHtml(t.title || '—')}</td>
                    <td>${matHtml}</td>
                    <td style="white-space: pre-wrap; color: var(--text-muted);">${notesHtml}</td>
                    <td style="width: 1%;">
                        <div class="admin-archive-actions">
                            <button class="btn-secondary edit-t-btn" data-index="${originalIndex}" style="padding: 5px 10px; font-size: 0.8rem;">Изменить</button>
                            <button class="btn-secondary del-t-btn" data-index="${originalIndex}" style="padding: 5px 10px; font-size: 0.8rem; color: var(--error); border-color: var(--border);">Удалить</button>
                        </div>
                    </td>
                </tr>
            `;
        }).join('');

        table.innerHTML = `
            <thead>
                <tr>
                    <th style="width: 28%;">Тема занятия</th>
                    <th style="width: 18%;">Материалы</th>
                    <th>Заметки</th>
                    <th style="width: 1%;">Действия</th>
                </tr>
            </thead>
            <tbody>${rowsHtml}</tbody>
        `;
        tList.appendChild(table);

        tList.querySelectorAll('.del-t-btn').forEach(btn => {
            bindTwoStepConfirm(btn, () => {
                const idx = parseInt(btn.dataset.index, 10);
                studentAdmin.archive.topics.splice(idx, 1);
                resetTopicForm();
                state.hasUnsavedAdminChanges = true;
                renderAdminArchiveLists();
                studentAdmin.hooks.updateCockpitSummaries();
            });
        });
        tList.querySelectorAll('.edit-t-btn').forEach(btn => {
            btn.onclick = (e) => {
                e.preventDefault();
                const idx = parseInt(e.target.dataset.index, 10);
                const item = studentAdmin.archive.topics[idx];
                if (!item) return;
                document.getElementById('arch-t-title-input').value = item.title || '';
                document.getElementById('arch-t-url-input').value = item.material_url || '';
                document.getElementById('arch-t-notes-input').value = item.notes || '';
                studentAdmin.archiveEdit.topic = idx;
                document.getElementById('btn-add-arch-topic').innerText = 'Сохранить';
                document.getElementById('btn-cancel-arch-topic').style.display = 'inline-flex';
                refreshArchiveLinkChips();
                renderAdminArchiveLists();
                document.getElementById('arch-t-title-input').focus();
            };
        });
    }

    const detailsH = document.getElementById('details-arch-hw');
    const summaryH = document.getElementById('summary-arch-hw');
    const hList = document.getElementById('admin-arch-hw-list');
    const hwCount = studentAdmin.archive.hw.length;
    detailsH.style.display = hwCount > 0 ? 'block' : 'none';
    if (summaryH) summaryH.textContent = `Сохранённые ДЗ (${hwCount})`;
    hList.innerHTML = '';

    if (hwCount > 0) {
        const reversedHw = studentAdmin.archive.hw.map((item, index) => ({ item, index })).reverse();
        const table = document.createElement('table');
        table.className = 'admin-archive-table';
        const rowsHtml = reversedHw.map(({ item: h, index: originalIndex }) => {
            const isEditing = originalIndex === studentAdmin.archiveEdit.hw;
            const taskHtml = (h.hw_url && h.hw_url.trim())
                ? formatLinksHtml(h.hw_url, h.hw_title || 'Задание')
                : `<span style="font-weight: 500; color: var(--text-main);">${escapeHtml(h.hw_title || '—')}</span>`;
            const solHtml = formatLinksHtml(h.student_hw_url, 'Решение', { muted: true });
            const feedbackHtml = h.feedback && h.feedback.trim()
                ? escapeHtml(h.feedback)
                : '<span style="color: var(--text-muted);">—</span>';
            return `
                <tr class="${isEditing ? 'editing-row' : ''}">
                    <td>${taskHtml}</td>
                    <td>${solHtml}</td>
                    <td style="white-space: pre-wrap; color: var(--text-muted);">${feedbackHtml}</td>
                    <td style="width: 1%;">
                        <div class="admin-archive-actions">
                            <button class="btn-secondary edit-h-btn" data-index="${originalIndex}" style="padding: 5px 10px; font-size: 0.8rem;">Изменить</button>
                            <button class="btn-secondary del-h-btn" data-index="${originalIndex}" style="padding: 5px 10px; font-size: 0.8rem; color: var(--error); border-color: var(--border);">Удалить</button>
                        </div>
                    </td>
                </tr>
            `;
        }).join('');

        table.innerHTML = `
            <thead>
                <tr>
                    <th style="width: 28%;">Задание</th>
                    <th style="width: 18%;">Решение ученика</th>
                    <th>Оценка / Обратная связь</th>
                    <th style="width: 1%;">Действия</th>
                </tr>
            </thead>
            <tbody>${rowsHtml}</tbody>
        `;
        hList.appendChild(table);

        hList.querySelectorAll('.del-h-btn').forEach(btn => {
            bindTwoStepConfirm(btn, () => {
                const idx = parseInt(btn.dataset.index, 10);
                studentAdmin.archive.hw.splice(idx, 1);
                resetHwForm();
                state.hasUnsavedAdminChanges = true;
                renderAdminArchiveLists();
                studentAdmin.hooks.updateCockpitSummaries();
            });
        });
        hList.querySelectorAll('.edit-h-btn').forEach(btn => {
            btn.onclick = (e) => {
                e.preventDefault();
                const idx = parseInt(e.target.dataset.index, 10);
                const item = studentAdmin.archive.hw[idx];
                if (!item) return;
                document.getElementById('arch-h-title-input').value = item.hw_title || '';
                document.getElementById('arch-h-hwurl-input').value = item.hw_url || '';
                document.getElementById('arch-h-solurl-input').value = item.student_hw_url || '';
                document.getElementById('arch-h-feedback-input').value = item.feedback || '';
                studentAdmin.archiveEdit.hw = idx;
                studentAdmin.archiveEdit.pendingHw = null;
                document.getElementById('btn-add-arch-hw').innerText = 'Сохранить';
                document.getElementById('btn-cancel-arch-hw').style.display = 'inline-flex';
                refreshArchiveLinkChips();
                renderAdminArchiveLists();
                document.getElementById('arch-h-title-input').focus();
            };
        });
    }
}

export function setupArchiveEvents(persTheoryContainer, persHwContainer) {
    studentAdmin.hooks.refreshArchiveLinkChips = refreshArchiveLinkChips;

    ['arch-t-url-input', 'arch-h-hwurl-input', 'arch-h-solurl-input'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.addEventListener('input', refreshArchiveLinkChips);
    });

    document.getElementById('btn-add-arch-hw').onclick = (e) => {
        e.preventDefault();
        const title = document.getElementById('arch-h-title-input').value.trim();
        const hwUrl = document.getElementById('arch-h-hwurl-input').value.trim();
        const solUrl = document.getElementById('arch-h-solurl-input').value.trim();
        const feedback = document.getElementById('arch-h-feedback-input').value.trim();
        if (!title) return;

        const dupIdx = studentAdmin.archive.hw.findIndex(h => h.hw_title === title);
        if (dupIdx > -1 && dupIdx !== studentAdmin.archiveEdit.hw) {
            const btn = e.target;
            const oldText = btn.innerText;
            btn.innerText = 'Уже существует';
            btn.style.backgroundColor = 'var(--error)';
            setTimeout(() => { btn.innerText = oldText; btn.style.backgroundColor = ''; }, 2000);
            return;
        }

        if (studentAdmin.archiveEdit.hw > -1) {
            studentAdmin.archive.hw[studentAdmin.archiveEdit.hw] = { hw_title: title, hw_url: hwUrl, student_hw_url: solUrl, feedback };
        } else {
            studentAdmin.archive.hw.push({ hw_title: title, hw_url: hwUrl, student_hw_url: solUrl, feedback });
        }

        if (studentAdmin.archiveEdit.pendingHw) {
            const pendingIdx = studentAdmin.archive.pending_hw.findIndex(p => p.id === studentAdmin.archiveEdit.pendingHw);
            if (pendingIdx > -1) {
                const [removed] = studentAdmin.archive.pending_hw.splice(pendingIdx, 1);
                studentAdmin.archive.removed_pending_hw.push(removed);
                renderPendingHW(studentAdmin.archive.pending_hw);
            }
            studentAdmin.archiveEdit.pendingHw = null;
        } else if (solUrl) {
            const solUrlClean = solUrl.replace(/\s/g, '');
            const pendingIdx = studentAdmin.archive.pending_hw.findIndex(p => (p.file_urls || []).join('').replace(/\s/g, '') === solUrlClean);
            if (pendingIdx > -1) {
                const [removed] = studentAdmin.archive.pending_hw.splice(pendingIdx, 1);
                studentAdmin.archive.removed_pending_hw.push(removed);
                renderPendingHW(studentAdmin.archive.pending_hw);
            }
        }

        resetHwForm();
        studentAdmin.hooks.closePreview();
        state.hasUnsavedAdminChanges = true;
        renderAdminArchiveLists();
        studentAdmin.hooks.updateCockpitSummaries();
    };

    document.getElementById('btn-cancel-arch-hw').onclick = (e) => {
        e.preventDefault();
        resetHwForm();
        studentAdmin.hooks.closePreview();
        renderAdminArchiveLists();
    };

    document.getElementById('btn-add-arch-topic').onclick = (e) => {
        e.preventDefault();
        const title = document.getElementById('arch-t-title-input').value.trim();
        const url = document.getElementById('arch-t-url-input').value.trim();
        const notes = document.getElementById('arch-t-notes-input').value.trim();
        if (!title) return;

        const dupIdx = studentAdmin.archive.topics.findIndex(t => t.title === title);
        if (dupIdx > -1 && dupIdx !== studentAdmin.archiveEdit.topic) {
            const btn = e.target;
            const oldText = btn.innerText;
            btn.innerText = 'Уже существует';
            btn.style.backgroundColor = 'var(--error)';
            setTimeout(() => { btn.innerText = oldText; btn.style.backgroundColor = ''; }, 2000);
            return;
        }

        if (studentAdmin.archiveEdit.topic > -1) {
            studentAdmin.archive.topics[studentAdmin.archiveEdit.topic] = { title, material_url: url, notes };
        } else {
            studentAdmin.archive.topics.push({ title, material_url: url, notes });
        }

        resetTopicForm();
        state.hasUnsavedAdminChanges = true;
        renderAdminArchiveLists();
        studentAdmin.hooks.updateCockpitSummaries();
    };

    document.getElementById('btn-cancel-arch-topic').onclick = (e) => {
        e.preventDefault();
        resetTopicForm();
        renderAdminArchiveLists();
    };

    document.getElementById('btn-quick-archive-topic').onclick = (e) => {
        e.preventDefault();
        const persTopic = document.getElementById('admin-pers-topic').value.trim();
        const title = persTopic || studentAdmin.selectedCourseData?.topic_title || '';
        const urls = collectActiveUrls(persTheoryContainer, 'pers-theory-url', studentAdmin.selectedCourseData?.theory_links);
        document.getElementById('arch-t-title-input').value = title;
        document.getElementById('arch-t-url-input').value = urls.join(' ');
        refreshArchiveLinkChips();
        document.getElementById('arch-t-notes-input').focus();
    };

    document.getElementById('btn-quick-archive-hw').onclick = (e) => {
        e.preventDefault();
        const persTopic = document.getElementById('admin-pers-topic').value.trim();
        const baseTopic = persTopic || studentAdmin.selectedCourseData?.topic_title;
        const title = baseTopic ? `ДЗ: ${baseTopic}` : 'Домашнее задание';
        const urls = collectActiveUrls(persHwContainer, 'pers-hw-url', studentAdmin.selectedCourseData?.hw_links);
        document.getElementById('arch-h-title-input').value = title;
        document.getElementById('arch-h-hwurl-input').value = urls.join(' ');
        refreshArchiveLinkChips();
        document.getElementById('arch-h-feedback-input').focus();
    };
}
