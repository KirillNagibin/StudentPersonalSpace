import { auth, db, doc, setDoc, arrayUnion, GAS_WEB_APP_URL } from './firebase-config.js?v=20261216a';
import { state } from './state.js?v=20261216a';

const MAX_TOPIC_LEN = 300;
const MAX_FILES_PER_SUBMISSION = 20;

function inferMimeType(file) {
    if (file.type) return file.type;
    const ext = (file.name.split('.').pop() || '').toLowerCase();
    const map = {
        jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png',
        webp: 'image/webp', heic: 'image/heic', heif: 'image/heif',
        pdf: 'application/pdf'
    };
    return map[ext] || 'application/octet-stream';
}

function formatFileSize(bytes) {
    if (bytes >= 1024 * 1024) return (bytes / (1024 * 1024)).toFixed(1) + ' МБ';
    return Math.max(1, Math.round(bytes / 1024)) + ' КБ';
}

const fileToBase64 = (blob) => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.readAsDataURL(blob);
    reader.onload = () => {
        const parts = (reader.result || '').split(',');
        if (parts.length < 2 || !parts[1]) reject(new Error('Не удалось прочитать файл'));
        else resolve(parts[1]);
    };
    reader.onerror = () => reject(new Error('Ошибка чтения файла'));
});

function compressImageIfNeeded(file) {
    const mime = inferMimeType(file);
    const fallback = { blob: file, fileName: file.name, mimeType: mime };
    if (!/^image\/(jpeg|jpg|png|webp)$/i.test(mime)) return Promise.resolve(fallback);

    return new Promise((resolve) => {
        const img = new Image();
        const objUrl = URL.createObjectURL(file);
        img.onload = () => {
            URL.revokeObjectURL(objUrl);
            const MAX_DIM = 2000;
            let width = img.naturalWidth || img.width;
            let height = img.naturalHeight || img.height;

            if (width <= MAX_DIM && height <= MAX_DIM && file.size <= 1.2 * 1024 * 1024) {
                resolve(fallback);
                return;
            }

            if (width > MAX_DIM || height > MAX_DIM) {
                const scale = Math.min(MAX_DIM / width, MAX_DIM / height);
                width = Math.round(width * scale);
                height = Math.round(height * scale);
            }

            const canvas = document.createElement('canvas');
            canvas.width = width;
            canvas.height = height;
            const ctx = canvas.getContext('2d');
            if (!ctx) { resolve(fallback); return; }

            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, width, height);
            ctx.drawImage(img, 0, 0, width, height);

            canvas.toBlob((blob) => {
                if (blob && blob.size > 0 && blob.size < file.size) {
                    const newName = file.name.replace(/\.[^.]+$/, '') + '.jpg';
                    resolve({ blob, fileName: newName, mimeType: 'image/jpeg' });
                } else {
                    resolve(fallback);
                }
            }, 'image/jpeg', 0.82);
        };
        img.onerror = () => {
            URL.revokeObjectURL(objUrl);
            resolve(fallback);
        };
        img.src = objUrl;
    });
}

const delay = (ms) => new Promise((res) => setTimeout(res, ms));

async function uploadFileToGAS(payload) {
    const response = await fetch(GAS_WEB_APP_URL, {
        method: "POST",
        redirect: "follow",
        headers: {
            "Content-Type": "text/plain;charset=utf-8"
        },
        body: JSON.stringify(payload)
    });

    if (!response.ok) {
        throw new Error(`Сервер загрузки вернул код ${response.status}`);
    }

    const rawText = await response.text();
    let result;
    try {
        result = JSON.parse(rawText);
    } catch (parseErr) {
        throw new Error("Сервер вернул некорректный ответ (возможно, файл слишком велик или ошибка скрипта).");
    }

    if (result.status === "success" && typeof result.url === "string" && result.url.trim()) {
        return result.url.trim();
    }
    throw new Error(result.message || "Сервер не вернул ссылку на загруженный файл.");
}

export function setupHomeworkUpload() {
    const hwDropzone = document.getElementById('hw-dropzone');
    const hwFileInput = document.getElementById('student-hw-files');
    const hwFileList = document.getElementById('hw-file-list');
    const hwSubmitBtn = document.getElementById('student-submit-hw');
    const hwStatus = document.getElementById('student-hw-status');

    function renderFileQueue() {
        hwFileList.innerHTML = '';
        state.studentFilesQueue.forEach((file, index) => {
            const item = document.createElement('div');
            item.className = 'file-item';
            const label = document.createElement('span');
            label.innerHTML = '<i data-lucide="file" style="width: 14px; margin-right: 8px; vertical-align: middle;"></i>';
            label.appendChild(document.createTextNode(`${file.name} (${formatFileSize(file.size)})`));

            const removeBtn = document.createElement('button');
            removeBtn.className = 'file-item-remove';
            removeBtn.dataset.index = index;
            removeBtn.innerHTML = '<i data-lucide="x" style="width: 16px;"></i>';
            removeBtn.onclick = (e) => {
                e.stopPropagation();
                if (state.isUploadingHw) return;
                state.studentFilesQueue.splice(index, 1);
                renderFileQueue();
            };

            item.appendChild(label);
            item.appendChild(removeBtn);
            hwFileList.appendChild(item);
        });
        if (window.lucide) window.lucide.createIcons({ root: hwFileList });
    }

    function handleFilesSelect(files) {
        const rejected = [];
        let limitExceeded = false;
        Array.from(files).forEach(file => {
            if (state.studentFilesQueue.length >= MAX_FILES_PER_SUBMISSION) {
                limitExceeded = true;
                return;
            }
            const mime = inferMimeType(file);
            const isImage = mime.startsWith('image/');
            const maxLimit = isImage ? 25 * 1024 * 1024 : 10 * 1024 * 1024;
            if (file.size > maxLimit) {
                rejected.push(`${file.name} (${formatFileSize(file.size)}, макс ${isImage ? 25 : 10} МБ)`);
                return;
            }
            state.studentFilesQueue.push(file);
        });
        if (hwStatus) {
            const messages = [];
            if (rejected.length > 0) messages.push(`Слишком большие файлы не добавлены: ${rejected.join(', ')}`);
            if (limitExceeded) messages.push(`Можно прикрепить не более ${MAX_FILES_PER_SUBMISSION} файлов за одну отправку.`);
            if (messages.length > 0) {
                hwStatus.textContent = messages.join(' ');
                hwStatus.style.color = "var(--error)";
            } else {
                hwStatus.textContent = '';
            }
        }
        renderFileQueue();
    }

    if (hwDropzone) {
        hwDropzone.addEventListener('click', () => { if (!state.isUploadingHw) hwFileInput.click(); });
        hwDropzone.addEventListener('dragover', (e) => { e.preventDefault(); if (!state.isUploadingHw) hwDropzone.classList.add('dragover'); });
        hwDropzone.addEventListener('dragleave', () => hwDropzone.classList.remove('dragover'));
        hwDropzone.addEventListener('drop', (e) => {
            e.preventDefault(); hwDropzone.classList.remove('dragover');
            if (!state.isUploadingHw && e.dataTransfer.files.length) handleFilesSelect(e.dataTransfer.files);
        });
        hwFileInput.addEventListener('change', (e) => {
            if (!state.isUploadingHw && e.target.files.length) handleFilesSelect(e.target.files);
            hwFileInput.value = '';
        });
    }

    if (hwSubmitBtn) {
        hwSubmitBtn.addEventListener('click', async () => {
            if (state.isUploadingHw) return;
            const topicName = document.getElementById('student-hw-topic').value.trim();
            if (!topicName) { hwStatus.textContent = "Укажите тему задания."; hwStatus.style.color = "var(--error)"; return; }
            if (topicName.length > MAX_TOPIC_LEN) { hwStatus.textContent = `Тема задания слишком длинная (максимум ${MAX_TOPIC_LEN} символов).`; hwStatus.style.color = "var(--error)"; return; }
            if (state.studentFilesQueue.length === 0) { hwStatus.textContent = "Прикрепите хотя бы один файл."; hwStatus.style.color = "var(--error)"; return; }
            if (state.studentFilesQueue.length > MAX_FILES_PER_SUBMISSION) { hwStatus.textContent = `Можно отправить не более ${MAX_FILES_PER_SUBMISSION} файлов за один раз.`; hwStatus.style.color = "var(--error)"; return; }
            if (!auth.currentUser) { hwStatus.textContent = "Сессия истекла. Перезайдите в кабинет."; hwStatus.style.color = "var(--error)"; return; }

            const filesToUpload = [...state.studentFilesQueue];
            state.isUploadingHw = true;
            hwSubmitBtn.disabled = true;
            hwSubmitBtn.textContent = "Отправка...";
            hwStatus.textContent = "Подготовка файлов к отправке... Не закрывайте страницу.";
            hwStatus.style.color = "var(--text-muted)";

            try {
                let idToken = await auth.currentUser.getIdToken();
                const uploadedUrls = [];

                for (let i = 0; i < filesToUpload.length; i++) {
                    const file = filesToUpload[i];
                    hwStatus.textContent = `Обработка и загрузка файла ${i + 1} из ${filesToUpload.length} (${file.name})... Держите экран включённым.`;

                    const prepared = await compressImageIfNeeded(file);
                    if (prepared.blob.size > 10 * 1024 * 1024) {
                        throw new Error(`Файл "${file.name}" даже после сжатия превышает 10 МБ (${formatFileSize(prepared.blob.size)}).`);
                    }

                    const base64 = await fileToBase64(prepared.blob);
                    const payload = {
                        idToken: idToken,
                        uid: state.currentUserUid,
                        fileData: base64,
                        fileName: prepared.fileName,
                        mimeType: prepared.mimeType,
                        studentName: state.currentUserName,
                        topicName: topicName
                    };

                    let fileUrl;
                    try {
                        fileUrl = await uploadFileToGAS(payload);
                    } catch (firstErr) {
                        hwStatus.textContent = `Повторная попытка загрузки файла ${i + 1} из ${filesToUpload.length}...`;
                        await delay(1500);
                        idToken = await auth.currentUser.getIdToken(true);
                        payload.idToken = idToken;
                        fileUrl = await uploadFileToGAS(payload);
                    }

                    uploadedUrls.push(fileUrl);
                    if (i < filesToUpload.length - 1) await delay(800);
                }

                if (uploadedUrls.length !== filesToUpload.length) {
                    throw new Error("Не удалось загрузить все файлы. Попробуйте отправить ещё раз.");
                }

                const newPendingItem = {
                    id: 'phw_' + Date.now().toString(36) + Math.random().toString(36).substr(2, 5),
                    topic: topicName,
                    subject: state.studentCurrentSubject,
                    file_urls: uploadedUrls,
                    timestamp: Date.now()
                };

                await setDoc(doc(db, 'students_progress', state.currentUserUid), {
                    pending_hw: arrayUnion(newPendingItem)
                }, { merge: true });

                hwStatus.textContent = `Решение успешно отправлено на проверку! (файлов: ${uploadedUrls.length})`;
                hwStatus.style.color = "var(--accent)";
                document.getElementById('student-hw-topic').value = '';
                state.studentFilesQueue = [];
                renderFileQueue();
            } catch (error) {
                console.error(error);
                hwStatus.textContent = "Ошибка при отправке: " + error.message;
                hwStatus.style.color = "var(--error)";
            } finally {
                state.isUploadingHw = false;
                hwSubmitBtn.disabled = false;
                hwSubmitBtn.textContent = "Отправить решение";
            }
        });
    }
}
