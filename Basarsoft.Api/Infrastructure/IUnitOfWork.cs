using System;
using Basarsoft.Api.Infrastructure.Repositories;

namespace Basarsoft.Api.Infrastructure
{
    /// <summary>
    /// Tek bir iş birimi (transaction) içinde birden çok repository işlemini yönetir.
    /// </summary>
    public interface IUnitOfWork : IDisposable
    {
        /// <summary>
        /// İstediğin entity için repository instance'ı verir (lazy).
        /// </summary>
        IGenericRepository<T> Repository<T>() where T : class;

        /// <summary>
        /// Yapılan değişiklikleri veritabanına yazar.
        /// </summary>
        int SaveChanges();
    }
}