//! Job Object Windows dengan KILL_ON_JOB_CLOSE: bila aplikasi crash/dimatikan paksa, OS menutup handle job
//! dan semua proses di dalamnya (launcher, server, worker, terminal MT5) ikut mati.
use std::os::windows::io::AsRawHandle;
use windows::Win32::Foundation::{CloseHandle, HANDLE};
use windows::Win32::System::JobObjects::*;

pub struct Job(HANDLE);
unsafe impl Send for Job {}

impl Job {
    pub fn new_kill_on_close() -> Result<Job, String> {
        unsafe {
            let h = CreateJobObjectW(None, None).map_err(|e| format!("CreateJobObject: {e}"))?;
            let mut info = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
            info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
            SetInformationJobObject(
                h,
                JobObjectExtendedLimitInformation,
                &info as *const _ as *const std::ffi::c_void,
                std::mem::size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
            )
            .map_err(|e| format!("SetInformationJobObject: {e}"))?;
            Ok(Job(h))
        }
    }

    pub fn assign(&self, child: &std::process::Child) -> Result<(), String> {
        unsafe { AssignProcessToJobObject(self.0, HANDLE(child.as_raw_handle() as _)).map_err(|e| format!("AssignProcessToJobObject: {e}")) }
    }
}

impl Drop for Job {
    fn drop(&mut self) {
        unsafe {
            let _ = CloseHandle(self.0);
        }
    }
}
