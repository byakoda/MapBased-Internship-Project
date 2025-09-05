using System;
using System.Collections.Generic;
using System.Linq;
using Microsoft.EntityFrameworkCore;

using Basarsoft.Api.Interfaces;
using Basarsoft.Api.Infrastructure;

// Entity alias’ları
using EntityGeometry    = Basarsoft.Api.Entity.Geometry;
using CreateGeometryDto = Basarsoft.Api.Entity.CreateGeometryDto;
using UpdateGeometryDto = Basarsoft.Api.Entity.UpdateGeometryDto;
using AppGeometryType   = Basarsoft.Api.Entity.GeometryType;

// NTS alias’ları
using NTS = NetTopologySuite.Geometries;
using NetTopologySuite;
using NetTopologySuite.IO;

namespace Basarsoft.Api.Services
{
    public class EfGeometryService : IGeometryService
    {
        private readonly AppDbContext _db;

        // Uyarısız reader (değiştirmiyoruz)
        private static readonly WKTReader _wktReader =
            new WKTReader(NtsGeometryServices.Instance);

        private static readonly WKTWriter _wktWriter =
            new WKTWriter { MaxCoordinatesPerLine = int.MaxValue };

        public EfGeometryService(AppDbContext db) { _db = db; }

        public IEnumerable<EntityGeometry> GetAll(AppGeometryType? type = null)
        {
            var q = _db.Geometries.AsQueryable().OrderBy(g => g.Id);
            if (type is not null) q = q.Where(g => g.Type == type.Value).OrderBy(g => g.Id);
            return q.ToList();
        }

        public EntityGeometry? GetById(int id) =>
            _db.Geometries.FirstOrDefault(g => g.Id == id);

        public EntityGeometry Add(CreateGeometryDto dto)
        {
            ValidateDto(dto);

            var g = ReadGeometry(dto.WKT);
            g.SRID = 4326; // <<< SRID 4326 ZORUNLU
            ValidateGeometryShape(g);
            var type = DetectType(g);

            EnsureNotDuplicate(type, g);

            var entity = new EntityGeometry
            {
                Name = dto.Name,
                Type = type,
                Geom = g
            };

            _db.Geometries.Add(entity);
            _db.SaveChanges();
            return entity;
        }

        public IReadOnlyList<EntityGeometry> AddRange(IReadOnlyList<CreateGeometryDto> dtos)
        {
            if (dtos is null || dtos.Count == 0)
                throw new ArgumentException("At least one item is required.", nameof(dtos));

            var seen = new HashSet<(AppGeometryType type, string wkt)>();
            var list = new List<EntityGeometry>(dtos.Count);

            foreach (var dto in dtos)
            {
                ValidateDto(dto);
                var g = ReadGeometry(dto.WKT);
                g.SRID = 4326; // <<< SRID 4326 ZORUNLU
                ValidateGeometryShape(g);
                var type = DetectType(g);

                var norm = _wktWriter.Write(g);
                if (!seen.Add((type, norm)))
                    throw new ArgumentException("Duplicate geometry detected in the same request (same coordinates).");

                EnsureNotDuplicate(type, g);

                list.Add(new EntityGeometry { Name = dto.Name, Type = type, Geom = g });
            }

            _db.Geometries.AddRange(list);
            _db.SaveChanges();
            return list;
        }

        public EntityGeometry? Update(int id, UpdateGeometryDto dto)
        {
            ValidateDto(dto);

            var entity = _db.Geometries.FirstOrDefault(g => g.Id == id);
            if (entity is null) return null;

            var g = ReadGeometry(dto.WKT);
            g.SRID = 4326; // <<< SRID 4326 ZORUNLU
            ValidateGeometryShape(g);
            var type = DetectType(g);

            EnsureNotDuplicate(type, g, excludeId: id);

            entity.Name = dto.Name;
            entity.Type = type;
            entity.Geom = g;

            _db.SaveChanges();
            return entity;
        }

        public bool Delete(int id)
        {
            var entity = _db.Geometries.Find(id);
            if (entity is null) return false;
            _db.Geometries.Remove(entity);
            _db.SaveChanges();
            return true;
        }

        // ----- helpers -----

        private static void ValidateDto(CreateGeometryDto dto)
        {
            if (dto is null) throw new ArgumentNullException(nameof(dto));
            if (string.IsNullOrWhiteSpace(dto.Name))
                throw new ArgumentException("Name is required.", nameof(dto.Name));
            if (dto.Name.Length > 50)
                throw new ArgumentException("Name cannot be longer than 50 characters.", nameof(dto.Name));
            if (string.IsNullOrWhiteSpace(dto.WKT))
                throw new ArgumentException("WKT is required.", nameof(dto.WKT));
        }

        private static void ValidateDto(UpdateGeometryDto dto)
        {
            if (dto is null) throw new ArgumentNullException(nameof(dto));
            if (string.IsNullOrWhiteSpace(dto.Name))
                throw new ArgumentException("Name is required.", nameof(dto.Name));
            if (dto.Name.Length > 50)
                throw new ArgumentException("Name cannot be longer than 50 characters.", nameof(dto.Name));
            if (string.IsNullOrWhiteSpace(dto.WKT))
                throw new ArgumentException("WKT is required.", nameof(dto.WKT));
        }

        private static NTS.Geometry ReadGeometry(string wkt)
        {
            try { return _wktReader.Read(wkt); }
            catch (Exception ex) { throw new ArgumentException($"Invalid WKT: {ex.Message}", nameof(wkt)); }
        }

        private static void ValidateGeometryShape(NTS.Geometry g)
        {
            if (g.IsEmpty) throw new ArgumentException("Geometry cannot be empty.");
            if (!g.IsValid) throw new ArgumentException("Geometry is invalid.");

            switch (g)
            {
                case NTS.LineString ls:
                    if (ls.NumPoints < 2 || ls.Length == 0)
                        throw new ArgumentException("LineString must have at least two distinct points and non-zero length.");
                    break;

                case NTS.Polygon poly:
                    if (poly.Area <= 0)
                        throw new ArgumentException("Polygon area must be greater than zero.");
                    break;
            }
        }

        private static AppGeometryType DetectType(NTS.Geometry g) =>
            g switch
            {
                NTS.Point      => AppGeometryType.Point,
                NTS.LineString => AppGeometryType.LineString,
                NTS.Polygon    => AppGeometryType.Polygon,
                _              => throw new ArgumentException("Only POINT, LINESTRING, POLYGON are supported.")
            };

        private void EnsureNotDuplicate(AppGeometryType type, NTS.Geometry g, int? excludeId = null)
        {
            var query = _db.Geometries.AsNoTracking().Where(x => x.Type == type);
            if (excludeId.HasValue) query = query.Where(x => x.Id != excludeId.Value);

            if (query.ToList().Any(x => x.Geom != null && x.Geom.EqualsTopologically(g)))
                throw new ArgumentException("An identical geometry already exists (same coordinates).");
        }
    }
}