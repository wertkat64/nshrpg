use std::collections::HashMap;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct StorageIoError;

pub trait StorageLike {
    fn get_item(&self, key: &str) -> Result<Option<String>, StorageIoError>;
    fn set_item(&mut self, key: &str, value: &str) -> Result<(), StorageIoError>;
    fn remove_item(&mut self, key: &str) -> Result<(), StorageIoError>;
}

#[derive(Debug, Default, Clone)]
pub struct MemoryStorage {
    pub data: HashMap<String, String>,
    pub fail_read: bool,
    pub fail_write: bool,
}

impl MemoryStorage {
    pub fn new() -> Self {
        Self::default()
    }
}

impl StorageLike for MemoryStorage {
    fn get_item(&self, key: &str) -> Result<Option<String>, StorageIoError> {
        if self.fail_read {
            return Err(StorageIoError);
        }
        Ok(self.data.get(key).cloned())
    }

    fn set_item(&mut self, key: &str, value: &str) -> Result<(), StorageIoError> {
        if self.fail_write {
            return Err(StorageIoError);
        }
        self.data.insert(key.to_string(), value.to_string());
        Ok(())
    }

    fn remove_item(&mut self, key: &str) -> Result<(), StorageIoError> {
        if self.fail_write {
            return Err(StorageIoError);
        }
        self.data.remove(key);
        Ok(())
    }
}

#[derive(Debug, Default, Clone, Copy)]
pub struct BrowserStorage;

impl BrowserStorage {
    #[cfg(target_arch = "wasm32")]
    fn local_storage() -> Option<web_sys::Storage> {
        web_sys::window()?.local_storage().ok().flatten()
    }

    pub fn is_available() -> bool {
        #[cfg(target_arch = "wasm32")]
        {
            Self::local_storage().is_some()
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            false
        }
    }
}

impl StorageLike for BrowserStorage {
    #[cfg(target_arch = "wasm32")]
    fn get_item(&self, key: &str) -> Result<Option<String>, StorageIoError> {
        let storage = Self::local_storage().ok_or(StorageIoError)?;
        storage.get_item(key).map_err(|_| StorageIoError)
    }

    #[cfg(not(target_arch = "wasm32"))]
    fn get_item(&self, _key: &str) -> Result<Option<String>, StorageIoError> {
        Err(StorageIoError)
    }

    #[cfg(target_arch = "wasm32")]
    fn set_item(&mut self, key: &str, value: &str) -> Result<(), StorageIoError> {
        let storage = Self::local_storage().ok_or(StorageIoError)?;
        storage.set_item(key, value).map_err(|_| StorageIoError)
    }

    #[cfg(not(target_arch = "wasm32"))]
    fn set_item(&mut self, _key: &str, _value: &str) -> Result<(), StorageIoError> {
        Err(StorageIoError)
    }

    #[cfg(target_arch = "wasm32")]
    fn remove_item(&mut self, key: &str) -> Result<(), StorageIoError> {
        let storage = Self::local_storage().ok_or(StorageIoError)?;
        storage.remove_item(key).map_err(|_| StorageIoError)
    }

    #[cfg(not(target_arch = "wasm32"))]
    fn remove_item(&mut self, _key: &str) -> Result<(), StorageIoError> {
        Err(StorageIoError)
    }
}
