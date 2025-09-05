using System;
using System.Collections.Concurrent;
using Basarsoft.Api.Infrastructure.Repositories;

namespace Basarsoft.Api.Infrastructure
{
    /// <summary>
    /// EF Core AppDbContext üzerinde çalışan Unit of Work.
    /// </summary>
    public class UnitOfWork : IUnitOfWork
    {
        private readonly AppDbContext _db;
        private bool _disposed;

        // T -> repository instance cache
        private readonly ConcurrentDictionary<Type, object> _repositories = new();

        public UnitOfWork(AppDbContext db)
        {
            _db = db;
        }

        public IGenericRepository<T> Repository<T>() where T : class
        {
            var type = typeof(T);
            if (_repositories.TryGetValue(type, out var repo))
                return (IGenericRepository<T>)repo;

            var instance = new GenericRepository<T>(_db);
            _repositories[type] = instance;
            return instance;
        }

        public int SaveChanges() => _db.SaveChanges();

        protected virtual void Dispose(bool disposing)
        {
            if (!_disposed)
            {
                if (disposing)
                {
                    _db.Dispose();
                }
                _disposed = true;
            }
        }

        public void Dispose()
        {
            Dispose(true);
            GC.SuppressFinalize(this);
        }
    }
}