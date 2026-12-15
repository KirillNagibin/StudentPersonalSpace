export const state = {
    unsubCourse: null,
    unsubProgress: null,

    currentCourseData: null,
    currentProgressData: null,
    currentUserUid: null,
    currentUserName: null,

    // Состояние ученика
    studentCurrentSubject: 'physics',
    studentRawDbData: {},
    studentFilesQueue: [],
    isUploadingHw: false,

    // Состояние админки
    adminCurrentSubject: 'physics',
    adminCourseSubject: 'physics',
    adminFcFilter: 'all',
    coursesMeta: {},
    adminRawUserData: {},
    selectedStudentUid: null,
    activeAdminCourseId: '',
    hasUnsavedAdminChanges: false,
    adminLogicSetup: false,

    // Callback автосохранения (регистрируется при инициализации админки)
    triggerAdminAutoSave: null
};
